"""Small, disposable read models for the local SQLite UI. Never used to authorize actions."""
from datetime import date, datetime
import gzip
import hashlib
import json
import os
import secrets

from . import companies, master
from .company_logo_assets import ASSET_FOLDER
from .store import digest
from .workspaces import inside, settings


MAX_CACHED_BYTES = 4 * 1024 * 1024
# Changing a queue choice or an application slot does not change lexical ranking.
DISPLAY_FIELDS = {'saved', 'removals', 'careers_url', 'matched_skill_evidence',
                  'hiring_employer_verified', 'application_blocker', 'pending_blocker', 'company'}


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()


def compressed(value):
    return gzip.compress(compact(value), compresslevel=1, mtime=0)


def defer_description(job):
    if job.get('description'):
        job['description_sha256'] = digest(job.pop('description').encode())


def time_boundaries(state, now):
    """The next listing freshness or cooldown transition can happen without a save."""
    previous, upcoming = None, float('inf')
    for rows, field, delay in ((state['jobs'], 'checked_at', 86400),
                               (state.get('company_rounds', []), 'cooldown_until', 0)):
        for row in rows:
            if not row.get(field):
                continue
            try:
                instant = datetime.fromisoformat(row[field])
                if instant.tzinfo is None:
                    continue
                stamp = instant.timestamp() + delay
            except (ValueError, TypeError, OverflowError):
                continue
            if stamp > now:
                upcoming = min(stamp, upcoming)
            elif previous is None or stamp > previous:
                previous = stamp
    return previous, upcoming


def logo_stamps(root):
    # The image endpoint still verifies the PNG and checksum on every read.
    try:
        with os.scandir(inside(root, ASSET_FOLDER)) as entries:
            return {entry.name: (s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
                    for entry in entries if entry.name.endswith('.png')
                    for s in [entry.stat(follow_symlinks=False)]}
    except (OSError, ValueError):
        return None


class BrowserView:
    """One compressed overview and one ranking per server, discarded on workspace switch."""

    def __init__(self, service):
        self.service = service
        self.version = self.key = self.body = self.ranking = None
        self.rank_inputs = None
        self.since = self.until = 0

    def inputs(self):
        w = self.service.w
        with w.lock:
            snapshot = w.database.summary()
            external = w.database.connection.execute('PRAGMA data_version').fetchone()[0]
        try:
            permissions = digest(w.permissions_path().read_bytes())
        except FileNotFoundError:
            permissions = None
        return (snapshot, external, date.today(), settings(w.path), permissions,
                master.status(w, baseline={}), logo_stamps(w.path))

    def overview(self, known=None):
        key = self.inputs()
        now = companies.clock().timestamp()
        if key == self.key and self.since <= now < self.until:
            if known == self.version:
                return None
            if self.body is not None:
                return self.body

        state = self.service.state(check_files=False)
        previous, until = time_boundaries(state, now)
        match_key = hashlib.sha256(compact([date.today().isoformat(), previous, state['facts']]))
        for job in state['jobs']:
            defer_description(job)
            match_key.update(compact({k: v for k, v in job.items() if k not in DISPLAY_FIELDS}))
            match_key.update(b'1' if job.get('company', {}).get('cooling') else b'0')
        state['_workspace']['matching_key'] = match_key.hexdigest()
        for name in ('employer_links', 'company_rounds', 'employers'):
            state.pop(name, None)
        body = compressed({'state': state})
        self.key, self.since, self.until = key, now, until
        self.version = secrets.token_hex(16)
        self.body = body if len(body) <= MAX_CACHED_BYTES else None
        rank_inputs = (match_key.digest(), digest(compact(state['profiles'])))
        if self.rank_inputs != rank_inputs:
            self.ranking = None
        self.rank_inputs = rank_inputs
        return body

    def rank(self, args):
        now = companies.clock().timestamp()
        current = self.since <= now < self.until and self.key == self.inputs()
        board = args.get('board') is True
        key = (args['profile_id'], board)
        if current and self.ranking and self.ranking[0] == key:
            return self.ranking[1]
        rows = self.service.rank(args['profile_id'], overview=True)
        for row in rows:
            job = row['job']
            if board:
                # The board joins the latest overview by ID. Only the separate
                # ranking tool displays pay guidance or uses listing copies.
                row['job'] = {'id': job['id']}
                row['match']['salary_expectation'] = {}
                continue
            defer_description(job)
            row['job'] = {key: job[key] for key in ('id', 'title', 'employer', 'location', 'city',
                                                   'url', 'salary', 'description_sha256') if key in job}
        body = compressed({'result': rows})
        if current and len(body) <= MAX_CACHED_BYTES:
            self.ranking = (key, body)
        return body

    def detail(self, action, args):
        w = self.service.w
        with w.lock:
            if action == 'job-description':
                description = w.database.record('jobs', args['id']).get('description', '')
                if digest(description.encode()) != args['sha256']:
                    raise ValueError('Listing changed. Refresh and reopen the role.')
                return description
            app = w.database.record('applications', args['id'])
            return self.service.check_application_files(app, settings(w.path))
