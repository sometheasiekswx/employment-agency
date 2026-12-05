"""SQLite workspace records and their readable, recoverable Git snapshots."""

from contextlib import contextmanager
from datetime import timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import stat

from .store import atomic, digest
from .workspaces import inside, settings, time_zone
from .application_queue import QUEUE_SECTIONS

DATABASE = 'workspace.sqlite3'
SNAPSHOT_SCHEMA = 3
STORAGE = 'sqlite'
DATABASE_VERSION = 7
MANIFEST = 'state.json'
SNAPSHOT_FOLDER = 'state'
IGNORE = '/workspace.sqlite3*'


def ensure_git_rules(root):
    rules = {
        '.gitignore': [IGNORE],
        '.gitattributes': ['state.json text eol=lf', 'state/**/*.json text eol=lf'],
    }
    for name, lines in rules.items():
        path = inside(root, name)
        original = path.read_bytes() if path.exists() else b''
        missing = [line.encode() for line in lines if line.encode() not in original.splitlines()]
        if missing:
            separator = b'\n' if original and not original.endswith(b'\n') else b''
            atomic(path, original + separator + b'\n'.join(missing) + b'\n')


METADATA = 'state/workspace.json'
COMMENTS = 'application-comments'
EVIDENCE = 'requirement-evidence'
INTERNAL_SECTIONS = (COMMENTS, EVIDENCE)
EMPLOYER_SUBMISSION_SECTIONS = {'employers', 'company_rounds'}


def serialized(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + '\n').encode('utf-8')


def is_sqlite(value):
    return isinstance(value, dict) and value.get('schema') == SNAPSHOT_SCHEMA and value.get('storage') == STORAGE


def segment(value):
    if re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,89}', value) and not re.fullmatch(
        r'con|prn|aux|nul|com[1-9]|lpt[1-9]', value
    ):
        return value
    return '_' + digest(value.encode('utf-8'))


def section_folder(name):
    return 'application-versions' if name == 'applications' else segment(name)


def related_records(files, name, item, parent_path):
    if not isinstance(item, dict) or not isinstance(item.get('id'), str):
        return item
    if name not in ('applications', 'jobs'):
        return item
    key = parent_path.rsplit('/', 1)[-1].removesuffix('.json')
    if name == 'applications' and isinstance(item.get('comments'), list):
        for index, comment in enumerate(item['comments']):
            path = f'state/{COMMENTS}/{key}.{index}.json'
            files[path] = (COMMENTS, index, serialized({
                'order': index, 'record': comment, 'application_id': item['id'],
            }))
        return {**item, 'comments': []}
    if name == 'jobs' and isinstance(item.get('requirement_evidence'), dict):
        for requirement, evidence in item['requirement_evidence'].items():
            path = f'state/{EVIDENCE}/{key}.{digest(requirement.encode("utf-8"))}.json'
            files[path] = (EVIDENCE, 0, serialized({
                'job_id': item['id'], 'requirement': requirement, 'record': evidence,
            }))
        return {**item, 'requirement_evidence': {}}
    return item


def records(state, existing):
    metadata = {}
    files = {}
    sections = []
    for name, value in state.items():
        if name == 'consents':
            continue
        if not isinstance(value, list):
            metadata[name] = value
            continue
        sections.append(name)
        folder = 'state/' + section_folder(name) + '/'
        seen = set()
        entries = []
        for item in value:
            identifier = item.get('id') if isinstance(item, dict) else None
            if not isinstance(identifier, str) or not identifier:
                identifier = '_' + digest(serialized(item))
            base = folder + segment(identifier)
            path = base + '.json'
            occurrence = 0
            while path in seen:
                occurrence += 1
                path = f'{base}.{occurrence}.json'
            seen.add(path)
            entries.append((path, item))
        ordered = [existing.get(path, -1) for path, _ in entries]
        retained = [position for position in ordered if position >= 0]
        appended = all(position >= 0 for position in ordered[:len(retained)])
        preserve_order = appended and retained == sorted(retained)
        last = max(retained, default=-1)
        for index, (path, item) in enumerate(entries):
            position = ordered[index] if preserve_order and index < len(retained) else index
            if preserve_order and index >= len(retained):
                position = last + index - len(retained) + 1
            item = related_records(files, name, item, path)
            files[path] = (name, position, serialized({'order': position, 'record': item}))
    files[METADATA] = ('', 0, serialized({'fields': metadata, 'sections': sorted(sections)}))
    return files


def assemble(rows):
    values = {}
    groups = {}
    comments = {}
    evidence = {}
    for name, body in rows:
        record = json.loads(body)
        if name == '':
            values.update(record['fields'])
            for section in record['sections']:
                groups.setdefault(section, [])
        elif name == COMMENTS:
            comments.setdefault(record['application_id'], []).append((record['order'], record['record']))
        elif name == EVIDENCE:
            evidence.setdefault(record['job_id'], {})[record['requirement']] = record['record']
        else:
            groups.setdefault(name, []).append((record['order'], record['record']))
    for name, items in groups.items():
        values[name] = [value for _, value in sorted(items, key=lambda pair: pair[0])]
    for app in values.get('applications', []):
        if app['id'] in comments:
            app['comments'] = [value for _, value in sorted(comments[app['id']], key=lambda pair: pair[0])]
    for job in values.get('jobs', []):
        if job['id'] in evidence:
            job['requirement_evidence'] = evidence[job['id']]
    values['consents'] = {}
    return values


def snapshot_digest(hashes):
    return digest(serialized(sorted(hashes.items())))


def snapshot_stamps(root, directory=SNAPSHOT_FOLDER):
    """Enumerate regular JSON leaves once. Never follow a link into another tree."""
    folder = inside(root, directory)
    if not folder.exists():
        return
    if not folder.is_dir():
        raise ValueError('The Git snapshot directory is invalid')
    with os.scandir(folder) as entries:
        for entry in entries:
            info = entry.stat(follow_symlinks=False)
            name = entry.name
            if (':' in name or '\\' in name or stat.S_ISLNK(info.st_mode)
                    or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                raise ValueError('Unsafe path in the Git snapshot directory')
            # Finder adds this metadata when a user opens a directory. A
            # regular file with this exact name is never a snapshot record.
            if name == '.DS_Store' and stat.S_ISREG(info.st_mode):
                continue
            path = directory + '/' + name
            if stat.S_ISDIR(info.st_mode):
                yield from snapshot_stamps(root, path)
            elif stat.S_ISREG(info.st_mode) and name.endswith('.json'):
                yield path, (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
            else:
                raise ValueError('Unexpected file in the Git snapshot directory')


def read_snapshot(root):
    """Restore a verified snapshot without trusting the live database or host permissions."""
    root = Path(root).resolve()
    manifest = json.loads(inside(root, MANIFEST).read_bytes())
    if not is_sqlite(manifest):
        raise ValueError('Unsupported Git snapshot format')
    hashes = {}
    rows = []
    for name, _ in snapshot_stamps(root):
        data = inside(root, name).read_bytes()
        hashes[name] = digest(data)
        if name == METADATA:
            rows.append(('', data))
        else:
            parts = Path(name).parts
            if len(parts) != 3:
                raise ValueError('Invalid Git snapshot record path')
            rows.append((parts[1], data))
    if METADATA not in hashes or snapshot_digest(hashes) != manifest.get('sha256'):
        raise ValueError('Git snapshot is incomplete or has changed')
    metadata = json.loads(next(body for name, body in rows if not name))
    sections = {section_folder(name): name for name in metadata['sections']}
    sections.update({name: name for name in INTERNAL_SECTIONS})
    if 'applications' in metadata['sections']:
        sections['applications'] = 'applications'
    if any(name and name not in sections for name, _ in rows):
        raise ValueError('Unknown Git snapshot record section')
    state = assemble((sections.get(name, ''), body) for name, body in rows)
    if state.get('workspace_id') != manifest.get('workspace_id') or state.get('schema') != 2:
        raise ValueError('Git snapshot identity is invalid')
    return state


class SQLiteState:
    def __init__(self, root, *, create=False):
        self.root = root
        self.path = inside(root, DATABASE)
        if create:
            # Reserve the database with the same permissions as saved workspace files.
            os.close(os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
        try:
            self.connection = sqlite3.connect(
                f'{self.path.as_uri()}?mode=rw', uri=True,
                isolation_level=None, timeout=5, check_same_thread=False,
            )
        except sqlite3.Error as exc:
            raise ValueError('Workspace database is unavailable. Restore a verified backup or Git snapshot.') from exc
        self.status = 'pending'
        self.verified_stamps = {}
        try:
            self.connection.execute('PRAGMA foreign_keys = ON')
            version = self.connection.execute('PRAGMA user_version').fetchone()[0]
            if create and version == 0:
                self.connection.executescript("""
                    BEGIN IMMEDIATE;
                    CREATE TABLE records (
                        path TEXT PRIMARY KEY, section TEXT NOT NULL,
                        position INTEGER NOT NULL, body BLOB NOT NULL
                    );
                    CREATE INDEX records_section ON records(section, position);
                    CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                    CREATE TABLE snapshot_files (
                        path TEXT PRIMARY KEY, before_hash TEXT, after_hash TEXT
                    );
                    INSERT INTO metadata VALUES ('revision', '0'), ('published', '-1');
                    PRAGMA user_version = 1;
                    COMMIT;
                """)
                version = 1
            if version == 1:
                self.migrate_queue()
                version = 2
            if version == 2:
                with self.transaction():
                    if self.connection.execute('SELECT 1 FROM records LIMIT 1').fetchone():
                        self._save_records(self.read())
                    self.connection.execute('PRAGMA user_version = 3')
                version = 3
            if version in (3, 4):
                self.migrate_employer_submissions()
                version = 5
            if version == 5:
                self.migrate_agent_queue()
                version = 6
            if version == 6:
                self.migrate_pending_queues()
                version = 7
            if version != DATABASE_VERSION:
                raise ValueError('Unsupported workspace database version. Open a compatible build.')
            if self.connection.execute('PRAGMA quick_check').fetchone() != ('ok',):
                raise ValueError('Workspace database failed its integrity check. Restore a verified backup.')
        except (sqlite3.Error, ValueError) as exc:
            self.close()
            if isinstance(exc, ValueError):
                raise
            raise ValueError('Workspace database could not be read. Restore a verified backup.') from exc

    def migrate_queue(self):
        with self.transaction():
            self.connection.execute("""
                CREATE TABLE application_queue (
                    role_id TEXT PRIMARY KEY, application_id TEXT, stage TEXT NOT NULL,
                    archived INTEGER NOT NULL, decided_at REAL, saved INTEGER NOT NULL
                )
            """)
            self.connection.execute(
                'CREATE INDEX application_queue_stage ON application_queue(stage, decided_at DESC, role_id)'
            )
            self.connection.execute(
                'CREATE INDEX application_queue_saved ON application_queue(saved, decided_at DESC, role_id)'
            )
            if self.connection.execute('SELECT 1 FROM records LIMIT 1').fetchone():
                self.save_queue(self.read())
            self.connection.execute('PRAGMA user_version = 2')

    def save_queue(self, state):
        from .application_queue import project
        previous = {
            row[0]: row for row in self.connection.execute(
                'SELECT role_id, application_id, stage, archived, decided_at, saved FROM application_queue'
            )
        }
        current = {row[0]: row for row in project(state)}
        self.connection.executemany(
            'DELETE FROM application_queue WHERE role_id = ?',
            [(key,) for key in previous.keys() - current.keys()],
        )
        self.connection.executemany(
            'INSERT OR REPLACE INTO application_queue VALUES (?, ?, ?, ?, ?, ?)',
            [row for key, row in current.items() if previous.get(key) != row],
        )

    def queue_page(self, *, stage=None, historical=False, limit=None, offset=0):
        query = 'SELECT role_id, application_id, stage, archived FROM application_queue'
        filters, params = [], []
        if stage == 'saved':
            filters.append('saved = 1')
        elif stage:
            filters.append('stage = ?')
            params.append(stage)
        if not historical and stage not in ('saved', 'removed'):
            filters.append("(NOT archived OR stage IN ('removed', 'saved'))")
        if filters:
            query += ' WHERE ' + ' AND '.join(filters)
        query += ' ORDER BY decided_at DESC, role_id'
        if limit is not None:
            query += ' LIMIT ? OFFSET ?'
            params.extend((limit + 1, offset))
        rows = [{'job_id': row[0], 'application_id': row[1],
                 'stage': 'saved' if stage == 'saved' else row[2], 'archived': bool(row[3])}
                for row in self.connection.execute(query, params)]
        more = limit is not None and len(rows) > limit
        return {'rows': rows[:limit] if more else rows, 'next_offset': offset + limit if more else None}

    def migrate_agent_queue(self):
        with self.transaction():
            self.connection.execute('''
                CREATE TABLE agent_queue (
                    role_id TEXT PRIMARY KEY, application_id TEXT, marked_at TEXT NOT NULL
                )
            ''')
            self.connection.execute('CREATE INDEX agent_queue_order ON agent_queue(marked_at DESC, role_id)')
            if self.connection.execute('SELECT 1 FROM records LIMIT 1').fetchone():
                state = self.read()
                self.save_queue(state)
                self.save_agent_queue(state)
            self.connection.execute('PRAGMA user_version = 6')

    def migrate_pending_queues(self):
        with self.transaction():
            if self.connection.execute('SELECT 1 FROM records LIMIT 1').fetchone():
                state = self.read()
                self.save_queue(state)
                self.save_agent_queue(state)
            self.connection.execute('PRAGMA user_version = 7')

    def save_agent_queue(self, state):
        from .application_queue import project_agent_queue

        previous = {row[0]: row for row in self.connection.execute(
            'SELECT role_id, application_id, marked_at FROM agent_queue'
        )}
        current = {row[0]: row for row in project_agent_queue(state)}
        self.connection.executemany('DELETE FROM agent_queue WHERE role_id = ?',
                                    [(key,) for key in previous.keys() - current.keys()])
        self.connection.executemany('INSERT OR REPLACE INTO agent_queue VALUES (?, ?, ?)',
                                    [row for key, row in current.items() if previous.get(key) != row])

    def agent_queue_page(self, *, limit, offset):
        total = self.connection.execute('SELECT COUNT(*) FROM agent_queue').fetchone()[0]
        rows = [{'role_id': role, 'application_id': version, 'marked_at': marked}
                for role, version, marked in self.connection.execute('''
                    SELECT role_id, application_id, marked_at FROM agent_queue
                    ORDER BY marked_at DESC, role_id LIMIT ? OFFSET ?
                ''', (limit, offset))]
        return {'rows': rows, 'total': total, 'next_offset': offset + limit if offset + limit < total else None}

    def migrate_employer_submissions(self):
        from .companies import update_rounds

        with self.transaction():
            # Version 4 was an interim lifetime-count projection. Both paths
            # rebuild the derived table from the same authoritative history.
            self.connection.execute('DROP TABLE IF EXISTS employer_submissions')
            self.connection.execute("""
                CREATE TABLE employer_submissions (
                    employer_id TEXT PRIMARY KEY, name TEXT NOT NULL,
                    aliases TEXT NOT NULL, submitted_count INTEGER NOT NULL,
                    cooldown_until TEXT, cooldown_time_assumed INTEGER NOT NULL
                )
            """)
            self.connection.execute(
                'CREATE INDEX employer_submissions_cooldown ON employer_submissions(cooldown_until)'
            )
            if self.connection.execute('SELECT 1 FROM records LIMIT 1').fetchone():
                state = self.read()
                update_rounds(state, time_zone(settings(self.root)['timezone']))
                self._save_records(state)
                self.save_queue(state)
                self.save_employer_submissions(state)
            self.connection.execute('PRAGMA user_version = 5')

    def save_employer_submissions(self, state):
        rounds = {row['id']: row for row in state.get('company_rounds', [])}
        current = {}
        for employer in state.get('employers', []):
            status = rounds.get(employer['id'], {})
            until = status.get('cooldown_until')
            current[employer['id']] = (
                employer['name'], json.dumps(employer.get('aliases', []), ensure_ascii=False),
                len(status.get('submitted_vacancies', [])), until,
                int(status.get('cooldown_time_assumed', False)),
            )
        previous = {
            row[0]: tuple(row[1:]) for row in self.connection.execute(
                'SELECT employer_id, name, aliases, submitted_count, cooldown_until,'
                ' cooldown_time_assumed FROM employer_submissions'
            )
        }
        self.connection.executemany(
            'DELETE FROM employer_submissions WHERE employer_id = ?',
            [(employer_id,) for employer_id in previous.keys() - current.keys()],
        )
        self.connection.executemany(
            'INSERT OR REPLACE INTO employer_submissions VALUES (?, ?, ?, ?, ?, ?)',
            [(employer_id, *value) for employer_id, value in current.items()
             if value != previous.get(employer_id)],
        )

    def employers_to_avoid(self):
        from .companies import clock

        return [
            {'id': employer_id, 'name': name, 'aliases': json.loads(aliases),
             'submitted_count': count, 'cooldown_until': until, 'cooldown_time_assumed': bool(assumed)}
            for employer_id, name, aliases, count, until, assumed in self.connection.execute(
                'SELECT employer_id, name, aliases, submitted_count, cooldown_until,'
                ' cooldown_time_assumed FROM employer_submissions WHERE cooldown_until > ?'
                ' ORDER BY cooldown_until, name COLLATE NOCASE, employer_id',
                (clock().astimezone(timezone.utc).isoformat(),),
            )
        ]

    def close(self):
        self.connection.close()

    @contextmanager
    def transaction(self):
        try:
            self.connection.execute('BEGIN IMMEDIATE')
            try:
                yield
                self.connection.commit()
            except BaseException:
                self.connection.rollback()
                raise
        except sqlite3.Error as exc:
            raise ValueError('Workspace database change could not be saved. Check available space and retry.') from exc

    def meta(self, key):
        row = self.connection.execute('SELECT value FROM metadata WHERE key = ?', (key,)).fetchone()
        return row[0] if row else None

    def set_meta(self, key, value):
        self.connection.execute(
            'INSERT INTO metadata VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
            (key, str(value)),
        )

    def read(self):
        return assemble(self.connection.execute('SELECT section, body FROM records ORDER BY section, position'))

    def fields(self):
        row = self.connection.execute('SELECT body FROM records WHERE path = ?', (METADATA,)).fetchone()
        return json.loads(row[0])['fields']

    def collection(self, name):
        return [
            json.loads(row[0])['record'] for row in self.connection.execute(
                'SELECT body FROM records WHERE section = ? ORDER BY position', (name,)
            )
        ]

    def record(self, section, identifier):
        """Read one primary row. Split comments and requirement evidence stay separate."""
        if not isinstance(identifier, str) or not identifier:
            raise ValueError('Record not found')
        path = f'state/{section_folder(section)}/{segment(identifier)}.json'
        row = self.connection.execute(
            'SELECT body FROM records WHERE path = ? AND section = ?', (path, section)
        ).fetchone()
        if row:
            item = json.loads(row[0])['record']
            if item['id'] == identifier:
                return item
        raise ValueError('Record not found')

    def save(self, state):
        changed_sections = self._save_records(state)
        if changed_sections & EMPLOYER_SUBMISSION_SECTIONS:
            self.save_employer_submissions(state)
        if changed_sections & QUEUE_SECTIONS:
            self.save_agent_queue(state)

    def _save_records(self, state):
        positions = dict(self.connection.execute('SELECT path, position FROM records'))
        updated = records(state, positions)
        deleted = {}
        for path, section, position, body in self.connection.execute('SELECT path, section, position, body FROM records'):
            if path not in updated:
                deleted[path] = section
            elif updated[path] == (section, position, body):
                del updated[path]
        changed = [(path, *value) for path, value in updated.items()]
        if not deleted and not changed:
            return set()
        self.connection.executemany('DELETE FROM records WHERE path = ?', [(path,) for path in deleted])
        self.connection.executemany(
            'INSERT OR REPLACE INTO records(path, section, position, body) VALUES (?, ?, ?, ?)', changed
        )
        changed_sections = {section for _, section, _, _ in changed}
        changed_sections.update(deleted.values())
        if changed_sections & QUEUE_SECTIONS:
            self.save_queue(state)
        self.set_meta('revision', int(self.meta('revision')) + 1)
        return changed_sections

    def initialize(self, state):
        with self.transaction():
            self.save(state)
        self.publish(verify=True)
        if self.status != 'current':
            raise ValueError('Could not publish the initial Git snapshot. Check the workspace files.')

    def publish(self, *, verify=False):
        revision = self.meta('revision')
        if not verify and revision == self.meta('published') and self.status == 'current':
            return
        desired = {path: digest(body) for path, body in self.connection.execute('SELECT path, body FROM records')}
        def body_for(path):
            return self.connection.execute('SELECT body FROM records WHERE path = ?', (path,)).fetchone()[0]

        state = json.loads(body_for(METADATA))['fields']
        manifest = serialized({
            'schema': SNAPSHOT_SCHEMA, 'storage': STORAGE, 'workspace_id': state['workspace_id'],
            'revision': int(revision), 'sha256': snapshot_digest(desired),
        })
        desired[MANIFEST] = digest(manifest)
        expected = {
            path: (before, after)
            for path, before, after in self.connection.execute(
                'SELECT path, before_hash, after_hash FROM snapshot_files'
            )
        }
        try:
            actual, stamps = {}, {}
            # POSIX ctime changes even if a writer restores the old mtime.
            # Reuse only checksums for untouched files we will neither write
            # nor delete. Reopen, recovery and explicit verification hash all.
            cached = self.verified_stamps if not verify and self.status == 'current' and os.name == 'posix' else {}
            for path, stamp in snapshot_stamps(self.root):
                if path in desired and cached.get(path) == (stamp, desired[path]):
                    actual[path] = desired[path]
                else:
                    actual[path] = digest((self.root / path).read_bytes())
                if actual[path] == desired.get(path):
                    stamps[path] = (stamp, actual[path])
            filename = inside(self.root, MANIFEST)
            if filename.exists():
                actual[MANIFEST] = digest(filename.read_bytes())
            for path in set(actual) | set(expected):
                if actual.get(path) not in expected.get(path, (None, None)):
                    self.status = 'conflict'
                    return
            changed = [path for path in set(actual) | set(desired) if actual.get(path) != desired.get(path)]
            changed.sort(key=lambda path: (path == MANIFEST, path))
            with self.transaction():
                self.connection.executemany(
                    'INSERT OR REPLACE INTO snapshot_files VALUES (?, ?, ?)',
                    [(path, actual.get(path), desired.get(path))
                     for path in set(actual) | set(desired)
                     if expected.get(path) != (actual.get(path), desired.get(path))],
                )
            for path in changed:
                filename = inside(self.root, path)
                if path in desired:
                    body = manifest if path == MANIFEST else body_for(path)
                    atomic(filename, body, staging=inside(self.root, '.runtime/snapshot'))
                else:
                    filename.unlink()
            with self.transaction():
                self.connection.execute('DELETE FROM snapshot_files WHERE after_hash IS NULL')
                self.connection.execute('UPDATE snapshot_files SET before_hash = after_hash WHERE before_hash IS NOT after_hash')
                self.set_meta('published', revision)
            self.status = 'current'
            self.verified_stamps = stamps
        except (OSError, ValueError):
            self.status = 'pending'

    def summary(self):
        return {'status': self.status, 'revision': int(self.meta('revision')),
                'published_revision': int(self.meta('published'))}
