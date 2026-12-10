"""Exercise the live database and both portable recovery paths with fictional records."""

import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import unittest
import zipfile
from unittest.mock import patch

from employment_agency import packages, store
from employment_agency.service import Service
from employment_agency.sqlite_workspace import DATABASE, read_snapshot
import test_workflow


class SQLiteWorkspace(unittest.TestCase):
    setUp = test_workflow.Workflow.setUp
    tearDown = test_workflow.Workflow.tearDown
    seed = test_workflow.Workflow.seed

    def convert(self):
        source = self.w.path
        before = self.w.read()
        original = (source / 'state.json').read_bytes()
        self.w.close()
        destination = self.root / 'sqlite'
        store.migrate_sqlite(source, destination)
        self.assertEqual((source / 'state.json').read_bytes(), original)
        self.w = store.Workspace(destination, create=False)
        self.s = Service(self.w)
        expected = {**before, 'workspace_id': self.w.workspace_id, 'submission_attempts': [], 'consents': {}}
        self.assertEqual(self.w.read(), expected)
        self.assertEqual(read_snapshot(destination), expected)

    def test_migration_preserves_document_hash_and_effective_history(self):
        _, profile, job = self.seed()
        app = self.s.action('local-package', {'job_id': job['id'], 'profile_id': profile['id']})
        self.s.action('review', {'id': app['id'], 'status': 'submitted'})
        digest = store.digest(packages.path_for(self.w.path, app, 'resume.pdf').read_bytes())
        self.convert()
        self.assertEqual(self.s.state()['jobs'][0]['prior_application'], 'submitted')
        self.assertEqual(store.digest(packages.path_for(self.w.path, app, 'resume.pdf').read_bytes()), digest)

    def test_archive_and_git_snapshot_restore_into_isolated_folders(self):
        self.seed()
        self.convert()
        self.s.action('company-map', {'job_id': self.w.read()['jobs'][0]['id'], 'confirmed': True})
        self.s.action('save-job', {'id': self.w.read()['jobs'][0]['id'], 'saved': True})
        with self.w.edit() as state:
            state['consents']['agent'] = {'purpose': 'select_application_facts'}
        backup = self.w.export(self.root / 'sqlite.zip')
        if os.name != 'nt':
            self.assertEqual(stat.S_IMODE(backup.stat().st_mode), 0o600)
            self.assertEqual(stat.S_IMODE((self.w.path / DATABASE).stat().st_mode), 0o600)
        git = self.root / 'clone'
        shutil.copytree(self.w.path / 'state', git / 'state')
        shutil.copyfile(self.w.path / 'state.json', git / 'state.json')
        for kind, restore, source in (
            ('archive', store.restore, backup), ('snapshot', store.restore_snapshot, git)
        ):
            with self.subTest(kind=kind):
                path = self.root / kind
                restore(source, path)
                copy = store.Workspace(path, create=False)
                try:
                    self.assertTrue(copy.read()['jobs'][0]['saved'])
                    self.assertNotEqual(copy.workspace_id, self.w.workspace_id)
                    self.assertEqual(copy.read()['consents'], {})
                finally:
                    copy.close()
        with self.assertRaisesRegex(ValueError, 'database is missing'):
            store.Workspace(git, create=False)

    def package(self):
        _, profile, job = self.seed()
        self.convert()
        return self.s.action('local-package', {'job_id': job['id'], 'profile_id': profile['id']})

    def recovery_objects(self, root):
        return {path.name: path.read_bytes() for path in (root / '.recovery/objects').iterdir()}

    def rewrite(self, source, target, change):
        """Edit a backup and give it matching checksums."""
        with zipfile.ZipFile(source) as archive:
            files = {name: archive.read(name) for name in archive.namelist()}
        files.pop('checksums.json')
        portable = json.loads(files['state.json'])
        change(portable, files)
        files['state.json'] = store.encode(portable)
        files['checksums.json'] = store.encode({name: store.digest(body) for name, body in files.items()})
        with zipfile.ZipFile(target, 'w') as archive:
            for name, body in files.items():
                archive.writestr(name, body)
        return target

    def test_backup_stores_documents_once_and_restores_every_recovery_copy(self):
        app = self.package()
        before = self.recovery_objects(self.w.path)
        backup = self.w.export(self.root / 'once.zip')
        with zipfile.ZipFile(backup) as archive:
            names = archive.namelist()
            portable = json.loads(archive.read('state.json'))
            checks = json.loads(archive.read('checksums.json'))
            self.assertEqual(checks, {name: store.digest(archive.read(name)) for name in names if name != 'checksums.json'})
        self.assertFalse([name for name in names if name.startswith('.recovery/objects/')])
        self.assertEqual(set(portable['recovery_copies']), before.keys())
        restored = self.root / 'once'
        store.restore(backup, restored)
        self.assertEqual(self.recovery_objects(restored), before)
        # An edited document can still be replaced from the restored originals.
        self.assertEqual(packages.changed(restored, app), [])
        packages.path_for(restored, app, 'resume.pdf').write_bytes(b'damaged')
        self.assertEqual(len(packages.changed(restored, app)), 1)
        self.assertEqual(self.recovery_objects(restored), before)

    def test_backup_keeps_recovery_originals_that_differ_from_the_current_file(self):
        app = self.package()
        path = packages.path_for(self.w.path, app, 'resume.pdf')
        original = path.read_bytes()
        key = store.digest(original)
        path.write_bytes(b'edited outside the app')
        damaged = next(item for item in sorted((self.w.path / '.recovery/objects').iterdir()) if item.name != key)
        damaged.write_bytes(b'unreadable')
        before = self.recovery_objects(self.w.path)
        backup = self.w.export(self.root / 'edited.zip')
        with zipfile.ZipFile(backup) as archive:
            self.assertEqual(archive.read('.recovery/objects/' + key), original)
            self.assertEqual(archive.read('.recovery/objects/' + damaged.name), b'unreadable')
        restored = self.root / 'edited'
        store.restore(backup, restored)
        self.assertEqual(self.recovery_objects(restored), before)
        self.assertEqual((restored / path.relative_to(self.w.path)).read_bytes(), b'edited outside the app')

    def test_earlier_backups_with_repeated_documents_still_restore(self):
        self.package()
        before = self.recovery_objects(self.w.path)

        def earlier(portable, files):
            for key in portable.pop('recovery_copies'):
                files['.recovery/objects/' + key] = before[key]
            portable['schema'] = 3

        backup = self.rewrite(self.w.export(self.root / 'new.zip'), self.root / 'earlier.zip', earlier)
        store.restore(backup, self.root / 'earlier')
        self.assertEqual(self.recovery_objects(self.root / 'earlier'), before)

    def test_backup_with_invalid_recovery_list_is_refused(self):
        self.package()
        backup = self.w.export(self.root / 'valid.zip')
        changes = {
            'missing list': lambda portable, files: portable.pop('recovery_copies'),
            'unknown document': lambda portable, files: portable['recovery_copies'].append('0' * 64),
            'unsafe name': lambda portable, files: portable['recovery_copies'].append('../../outside'),
            'repeated document': lambda portable, files: portable['recovery_copies'].append(portable['recovery_copies'][0]),
            'conflicting file': lambda portable, files: files.update(
                {'.recovery/objects/' + portable['recovery_copies'][0]: b'other'}),
        }
        for label, change in changes.items():
            with self.subTest(label):
                target = self.root / label.replace(' ', '-')
                archive = self.rewrite(backup, self.root / (target.name + '.zip'), change)
                with self.assertRaisesRegex(ValueError, 'Invalid recovery documents'):
                    store.restore(archive, target)
                self.assertFalse(target.exists())

    def test_backup_with_a_recovery_path_that_differs_only_by_case_is_refused(self):
        self.package()
        backup = self.rewrite(self.w.export(self.root / 'valid.zip'), self.root / 'case.zip', lambda portable, files:
                              files.update({'.recovery/Objects/' + portable['recovery_copies'][0]: b'other'}))
        with self.assertRaisesRegex(ValueError, 'Duplicate archive paths'):
            store.restore(backup, self.root / 'case')
        self.assertFalse((self.root / 'case').exists())

    def test_backup_restores_empty_documents_and_copies_of_files_outside_applications(self):
        self.package()
        objects = self.w.path / '.recovery/objects'
        for name, body in {'imports/note.txt': b'fictional note', 'imports/empty.txt': b''}.items():
            (self.w.path / name).parent.mkdir(exist_ok=True)
            (self.w.path / name).write_bytes(body)
            (objects / store.digest(body)).write_bytes(body)
        before = self.recovery_objects(self.w.path)
        backup = self.w.export(self.root / 'other.zip')
        with zipfile.ZipFile(backup) as archive:
            self.assertEqual(set(json.loads(archive.read('state.json'))['recovery_copies']), before.keys())
        store.restore(backup, self.root / 'other')
        self.assertEqual(self.recovery_objects(self.root / 'other'), before)

    def test_json_backup_keeps_every_recovery_copy(self):
        _, profile, job = self.seed()
        self.s.action('local-package', {'job_id': job['id'], 'profile_id': profile['id']})
        before = self.recovery_objects(self.w.path)
        self.assertTrue(before)
        backup = self.w.export(self.root / 'json.zip')
        store.restore(backup, self.root / 'json')
        self.assertEqual(self.recovery_objects(self.root / 'json'), before)

    def test_size_limit_counts_a_stored_document_once(self):
        app = self.package()
        copies = sum(map(len, self.recovery_objects(self.w.path).values()))
        with zipfile.ZipFile(self.w.export(self.root / 'measure.zip')) as archive:
            stored = sum(info.file_size for info in archive.infolist())
            records = sum(archive.getinfo(name).file_size for name in ('state.json', 'checksums.json'))
        self.assertGreater(copies, records + 1000)
        with patch.object(store, 'ARCHIVE_LIMIT', stored + 1000):
            backup = self.w.export(self.root / 'within.zip')
            store.restore(backup, self.root / 'within')
        with patch.object(store, 'ARCHIVE_LIMIT', stored - 1000), self.assertRaisesRegex(ValueError, 'Archive too large'):
            self.w.export(self.root / 'records.zip')
        # An original that differs from the current file is stored, so it counts.
        packages.path_for(self.w.path, app, 'resume.pdf').write_bytes(b'edited outside the app')
        with patch.object(store, 'ARCHIVE_LIMIT', stored - records - 1000), \
                self.assertRaisesRegex(ValueError, 'Archive too large'):
            self.w.export(self.root / 'originals.zip')
        self.assertFalse((self.root / 'records.zip').exists())
        self.assertFalse((self.root / 'originals.zip').exists())

    def test_unzipped_backup_explains_that_it_must_be_restored(self):
        self.package()
        with zipfile.ZipFile(self.w.export(self.root / 'folder.zip')) as archive:
            archive.extractall(self.root / 'folder')
        with self.assertRaisesRegex(ValueError, 'database is missing'):
            store.Workspace(self.root / 'folder', create=False)

    def test_small_snapshot_update_and_repair_after_interruption(self):
        self.seed()
        self.s.action('job', {'title': 'Second role', 'description': 'Fictional vacancy', 'employer': 'Example'})
        self.convert()
        path = self.w.path
        id = self.w.read()['jobs'][0]['id']
        self.s.action('company-map', {'job_id': id, 'confirmed': True})
        files = lambda: {f.relative_to(path): f.read_bytes() for f in path.glob('state/**/*.json')}
        original = files()
        with patch('employment_agency.sqlite_workspace.atomic', side_effect=OSError('disk full')):
            self.s.action('save-job', {'id': id, 'saved': True})
        self.assertTrue(self.w.read()['jobs'][0]['saved'])
        self.assertEqual(self.w.database.summary()['status'], 'pending')
        self.w.close()
        self.w = store.Workspace(path, create=False)
        self.assertEqual(self.w.database.summary()['status'], 'current')
        self.assertEqual([f.as_posix() for f, body in files().items() if original[f] != body],
                         [f'state/jobs/{id}.json'])
        self.assertTrue(read_snapshot(path)['jobs'][0]['saved'])

    def test_external_git_edit_is_preserved_and_cannot_restore(self):
        self.seed()
        self.convert()
        job = self.w.read()['jobs'][0]
        self.s.action('company-map', {'job_id': job['id'], 'confirmed': True})
        path = self.w.path / 'state' / 'jobs' / (job['id'] + '.json')
        path.write_bytes(path.read_bytes() + b' ')
        changed = path.read_bytes()
        self.s.action('save-job', {'id': job['id'], 'saved': True})
        self.assertEqual(path.read_bytes(), changed)
        self.assertEqual(self.w.database.summary()['status'], 'conflict')
        with self.assertRaisesRegex(ValueError, 'incomplete or has changed'):
            store.restore_snapshot(self.w.path, self.root / 'failed')

    @unittest.skipUnless(shutil.which('git'), 'Git clone recovery')
    def test_git_clone_with_line_ending_conversion_restores_and_excludes_database(self):
        self.seed()
        self.convert()
        path = self.w.path
        subprocess.run(['git', 'init', '-q', str(path)], check=True)
        git = ['git', '-C', str(path)]
        subprocess.run([*git, 'add', '.gitignore', '.gitattributes', 'state.json', 'state'], check=True)
        subprocess.run([*git, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
                        'commit', '-qm', 'Fictional workspace snapshot'], check=True)
        clone = self.root / 'git-clone'
        subprocess.run(['git', '-c', 'core.autocrlf=true', 'clone', '-q', str(path), str(clone)], check=True)
        self.assertFalse((clone / DATABASE).exists())
        destination = self.root / 'clone-restored'
        store.restore_snapshot(clone, destination)
        with self.assertRaisesRegex(ValueError, 'already open'):
            store.Workspace(path, create=False)
        restored = store.Workspace(destination)
        try:
            self.assertEqual(restored.read()['jobs'], self.w.read()['jobs'])
        finally:
            restored.close()

    def test_interrupted_conversion_leaves_original_usable_and_no_destination(self):
        self.seed()
        source = self.w.path
        expected = self.w.read()
        self.w.close()
        destination = self.root / 'incomplete'
        with patch('employment_agency.sqlite_workspace.atomic', side_effect=OSError('disk full')):
            with self.assertRaisesRegex(ValueError, 'initial Git snapshot'):
                store.migrate_sqlite(source, destination)
        self.assertFalse(destination.exists())
        self.w = store.Workspace(source, create=False)
        self.assertEqual(self.w.read(), expected)

    def test_cli_initializes_sqlite_and_detects_missing_database(self):
        path = self.root / 'fresh'
        cmd = [sys.executable, '-m', 'employment_agency', '--workspace', str(path)]
        subprocess.run([*cmd, 'init'], check=True, capture_output=True)
        state = json.loads(subprocess.check_output([*cmd, 'state']))
        self.assertEqual(state['jobs'], [])
        self.assertTrue((path / DATABASE).is_file())
        self.assertIn('/workspace.sqlite3*', (path / '.gitignore').read_text())
        (path / DATABASE).unlink()
        result = subprocess.run([*cmd, 'state'], capture_output=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn(b'database is missing', result.stderr)
