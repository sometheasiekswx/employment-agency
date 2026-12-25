"""Read-only overview, private transport and workspace freshness contracts."""
from datetime import datetime, timedelta, timezone
import gzip
import json
import os
from pathlib import Path
from threading import Thread
from unittest import TestCase
from unittest.mock import patch
from urllib.request import Request, urlopen

from employment_agency import matching, packages, sqlite_workspace, store
from employment_agency.agent_execution import AgentExecution
from employment_agency.browser_view import BrowserView
from employment_agency.server import server
from employment_agency.workspaces import configure
import test_application_journey


def unpack(body):
    return json.loads(gzip.decompress(body))


class BrowserOverview(TestCase):
    setUp = test_application_journey.ApplicationJourney.setUp
    tearDown = test_application_journey.ApplicationJourney.tearDown
    seed = test_application_journey.ApplicationJourney.seed
    draft = test_application_journey.ApplicationJourney.draft
    map = test_application_journey.ApplicationJourney.map

    def test_scoped_history_skips_unrelated_folders_and_includes_each_city(self):
        base = self.w.path / 'applications'
        for name in ('A/Company/Engineer', 'B/Company/Engineer',
                     'A/Company/Manager', 'B/Other/Engineer'):
            folder = base / name / 'v1'
            folder.mkdir(parents=True)
            (folder / 'version.json').write_text('{"files":{}}')
        walk = os.walk
        visited = []

        def track(path):
            for directory, children, names in walk(path):
                visited.append(Path(directory).relative_to(base).as_posix())
                yield directory, children, names

        with patch.object(packages.os, 'walk', track):
            rows = list(packages.iter_versions(self.w.path, role='Engineer', employer='Company'))
        self.assertEqual(len(rows), 2)
        self.assertNotIn('B/Other', visited)
        self.assertNotIn('A/Company/Manager', visited)
        self.assertEqual(len(list(packages.iter_versions(self.w.path, role='Engineer'))), 3)
        self.assertFalse(list(packages.iter_versions(self.w.path, employer='../Other')))

    def test_overview_avoids_document_scan_and_polls_do_not_load_records(self):
        self.map()
        app = self.draft()
        view = BrowserView(self.s)
        with patch.object(packages, 'changed', side_effect=AssertionError('Scanned documents')):
            overview = unpack(view.overview())['state']
        self.assertTrue(overview['applications'][0]['file_check_required'])
        job = overview['jobs'][0]
        self.assertNotIn('description', job)
        self.assertNotIn('employer_links', overview)
        args = {'profile_id': self.profile['id']}
        ranked = view.rank(args)
        raw = self.s.action('rank', args)[0]['match']
        self.assertEqual(unpack(ranked)['result'][0]['match'],
                         {k: v for k, v in raw.items() if k not in ('fact_ids', 'reason')})
        with patch.object(self.w, 'read', side_effect=AssertionError('Read full workspace')):
            self.assertIsNone(view.overview(view.version))
            self.assertEqual(view.rank(args), ranked)
            self.assertEqual(view.detail('job-description', {'id': job['id'], 'sha256': job['description_sha256']}),
                             self.job['description'])
            checks = view.detail('application-file-check', app)
            self.assertEqual(checks['file_changes'], [])
            path = self.w.path / app['folder'] / app['documents']['resume.pdf']
            path.write_bytes(b'edited outside the app')
            self.assertIn(path.name, view.detail('application-file-check', app)['file_changes'])
        self.assertIn(path.name, self.s.state()['applications'][0]['file_changes'])
        with self.assertRaises(ValueError):
            packages.check_submission_version(self.w.path, app, job, [])

    def test_saved_choice_refreshes_the_board_without_invalidating_matching(self):
        self.map()
        view = BrowserView(self.s)
        before = unpack(view.overview())['state']
        args = {'profile_id': self.profile['id']}
        rank = view.rank(args)
        self.s.action('save-job', {'id': self.job['id'], 'saved': True})
        after = unpack(view.overview(view.version))['state']
        self.assertTrue(after['jobs'][0]['saved'])
        self.assertEqual(before['_workspace']['matching_key'], after['_workspace']['matching_key'])
        with patch.object(self.w, 'read', side_effect=AssertionError('Reranked an unchanged listing')):
            self.assertEqual(view.rank(args), rank)
        with self.w.edit() as state:
            state['jobs'][0]['description'] = 'New description'
        updated = unpack(view.overview(view.version))['state']
        self.assertNotEqual(after['_workspace']['matching_key'], updated['_workspace']['matching_key'])
        with self.assertRaisesRegex(ValueError, 'Listing changed'):
            view.detail('job-description', {'id': self.job['id'], 'sha256': before['jobs'][0]['description_sha256']})

    def test_board_sends_only_ids_and_does_not_replace_the_standalone_ranking(self):
        view = BrowserView(self.s)
        view.overview()
        args = {'profile_id': self.profile['id']}
        board = unpack(view.rank({**args, 'board': True}))['result'][0]
        full = unpack(view.rank(args))['result'][0]
        self.assertEqual(board['job'], {'id': full['job']['id']})
        self.assertIn('title', full['job'])
        self.assertEqual(board['match'], {**full['match'], 'salary_expectation': {}})

    def test_display_order_and_evidence_agree_with_full_shortlist(self):
        facts = [{'id': str(i), 'text': f'Developer skill{i}', 'confirmed': True} for i in range(25)]
        facts.append({'id': 'old', 'text': 'Straße', 'confirmed': True, 'retired': True})
        jobs = [{**self.job, 'title': title, 'employer': 'Employer', 'description': text,
                 'requirements': ['Leadership'], 'requirement_evidence': {'Leadership': {'fact_ids': links}}}
                for title, text, links in [
                    ('Developer', 'Excluded phrase', []), ('Designer', 'skill10 skill11', []),
                    ('Straße', '', ['10', 'old']), ('Developer', 'skill12', []), ('Other', '', []),
                ]]
        for available in (facts, []):
            for profile in ({}, {'exclude': ['excluded phrase']}):
                full = matching.ranked(jobs, profile, available)
                for row in full:
                    self.assertEqual(row['match']['has_matching_facts'], bool(row['match']['fact_ids']))
                    del row['match']['reason'], row['match']['fact_ids']
                self.assertEqual(matching.ranked(jobs, profile, available, overview=True), full)

    def test_role_poll_with_no_channel_skips_runtime_and_full_state_reads(self):
        agent = AgentExecution(self.s)
        args = {'job_ids': [self.job['id']]}
        channels = {name: {'available': False} for name in ('website', 'email', 'telegram')}
        with patch.object(agent, 'channels', return_value=channels), \
             patch.object(agent.runtime, 'readiness', side_effect=AssertionError('Started a process')), \
             patch.object(self.w, 'read', side_effect=AssertionError('Read full workspace')):
            self.assertEqual(agent.action('agent-application-status', args), {'runs': []})
            self.assertFalse(agent.capabilities(args)['roles'][0]['available'])
            with self.assertRaises(ValueError):
                agent.capabilities({'job_ids': [self.job['id'], self.job['id']]})

    def test_non_database_changes_and_elapsed_time_invalidate_the_overview(self):
        at = datetime.now(timezone.utc)
        with self.w.edit() as state:
            state['jobs'][0]['checked_at'] = (at - timedelta(hours=23)).isoformat()
        view = BrowserView(self.s)
        key = unpack(view.overview())['state']['_workspace']['matching_key']
        with patch('employment_agency.companies.clock', return_value=at + timedelta(hours=2)):
            later = unpack(view.overview(view.version))['state']
            self.assertNotEqual(key, later['_workspace']['matching_key'])
        view.overview()
        configure(self.w.path, {'label': 'Updated label'})
        self.assertEqual(unpack(view.overview(view.version))['state']['_workspace']['label'], 'Updated label')
        store.atomic(self.w.path / 'master/main.tex', b'New master')
        self.assertTrue(unpack(view.overview(view.version))['state']['_master']['changed'])
        store.atomic(self.w.permissions_path(), b'{"agent": {}}')
        self.assertIn('agent', unpack(view.overview(view.version))['state']['consents'])

    def test_snapshot_preserves_unrelated_external_edit_with_restored_mtime(self):
        path = self.w.path / 'state/jobs' / (self.job['id'] + '.json')
        self.w.database.publish(verify=True)
        original = path.stat()
        edited = path.read_bytes().replace(b'Python', b'Golang')
        path.write_bytes(edited)
        os.utime(path, ns=(original.st_atime_ns, original.st_mtime_ns))
        with self.w.edit() as state:
            state['identity']['name'] = 'Different name'
        self.assertEqual(self.w.database.status, 'conflict')
        self.assertEqual(path.read_bytes(), edited)

    def test_private_http_poll_and_workspace_switch(self):
        http = server(self.s, 0)
        thread = Thread(target=http.serve_forever, daemon=True)
        thread.start()
        url = 'http://127.0.0.1:' + str(http.server_port)
        headers = {'X-Workspace-View': 'overview', 'Accept-Encoding': 'gzip'}
        def read():
            return urlopen(Request(url + '/api/state', headers=headers), timeout=5)
        try:
            with read() as response:
                token = response.headers['X-Workspace-Token']
                headers['X-Workspace-Version'] = response.headers['X-Workspace-Version']
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                self.assertNotIn('token', unpack(response.read()))
            with read() as response:
                self.assertEqual(response.status, 204)
                self.assertEqual(response.read(), b'')
            with urlopen(url + '/api/state') as response:
                full = json.load(response)
                self.assertEqual(full['token'], token)
                self.assertEqual(full['state']['jobs'][0]['description'], self.job['description'])
            request = Request(url + '/api/workspace-create', data=store.encode({'path': str(self.root / 'other')}),
                              headers={'Origin': url, 'X-Workspace-Token': token, 'Content-Type': 'application/json'})
            with urlopen(request) as response:
                self.assertTrue(json.load(response)['result']['reload'])
            with read() as response:
                self.assertNotEqual(response.headers['X-Workspace-Token'], token)
                self.assertEqual(unpack(response.read())['state']['jobs'], [])
        finally:
            http.shutdown()
            http.server_close()
            thread.join()

    def test_finder_metadata_does_not_block_snapshot_publication_or_recovery(self):
        metadata = self.w.path / 'state/jobs/.DS_Store'
        metadata.write_bytes(b'Finder')
        with self.w.edit() as state:
            state['identity']['name'] = 'Updated name'
        self.assertEqual(self.w.database.status, 'current')
        self.assertEqual(sqlite_workspace.read_snapshot(self.w.path)['identity']['name'], 'Updated name')
        self.assertEqual(metadata.read_bytes(), b'Finder')
        extra = metadata.with_name('unknown.txt')
        extra.write_bytes(b'external')
        with self.assertRaisesRegex(ValueError, 'Unexpected file'):
            sqlite_workspace.read_snapshot(self.w.path)
        extra.unlink()
        if os.name == 'posix':
            metadata.unlink()
            metadata.symlink_to(self.w.path / 'state.json')
            with self.assertRaisesRegex(ValueError, 'Unsafe path'):
                sqlite_workspace.read_snapshot(self.w.path)
