"""Every job search ends with at most five fitting roles and some variety between them."""

import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import threading

from employment_agency import shortlist
from employment_agency.discovery_fetch import Fetch
from employment_agency.server import server
import test_company_avoid
import test_research_workflow


def ranked(*titles, employer=None):
    return [{'job': {'title': title, 'employer': employer or f'Employer {index}'}}
            for index, title in enumerate(titles)]


def titles(rows):
    return [row['job']['title'] for row in rows]


class VariedRoles(unittest.TestCase):
    def test_repeated_role_types_make_room_for_related_roles(self):
        rows = ranked('Software Engineer', 'Senior Software Engineer', 'Software Engineer II - Payments',
                      'Software Engineer (Remote)', 'Systems Analyst', 'Product Manager', 'Business Analyst')
        self.assertEqual(titles(shortlist.varied(rows)), [
            'Software Engineer', 'Systems Analyst', 'Product Manager', 'Business Analyst', 'Senior Software Engineer',
        ])

    def test_five_distinct_types_take_precedence_over_a_second_of_one_type(self):
        rows = ranked('Engineer', 'Senior Engineer', 'Analyst', 'Manager', 'Architect', 'Designer')
        self.assertEqual(shortlist.varied(rows), [rows[0], *rows[2:]])

    def test_the_same_role_at_one_employer_is_a_repeat(self):
        rows = ranked('IT Manager', 'IT Manager | Phnom Penh', employer='Fictional Systems') + ranked('Project Manager')
        self.assertEqual(titles(shortlist.varied(rows)),
                         ['IT Manager', 'Project Manager', 'IT Manager | Phnom Penh'])

    def test_only_two_of_one_type_are_presented_even_with_places_left(self):
        rows = ranked(*['Software Engineer'] * 8)
        self.assertEqual(shortlist.varied(rows), rows[:2])
        self.assertEqual(shortlist.varied([]), [])

    def test_titles_made_only_of_qualifiers_keep_their_own_type(self):
        self.assertEqual(shortlist.title_role_type('(Senior)'), '(senior)')
        self.assertEqual(shortlist.title_role_type('Full-Stack Developer'),
                         shortlist.title_role_type('Senior Full Stack Developer, Platform'))


class ResearchShortlist(unittest.TestCase):
    setUp = test_company_avoid.CompanyAvoid.setUp
    seed = test_company_avoid.CompanyAvoid.seed
    role = test_company_avoid.CompanyAvoid.role
    tearDown = test_research_workflow.ResearchWorkflow.tearDown
    start = test_research_workflow.ResearchWorkflow.start
    record = test_research_workflow.ResearchWorkflow.record
    logo = test_research_workflow.ResearchWorkflow.logo

    def pick(self, job, role_type, **changes):
        return {'job_id': job['id'], 'role_type': role_type, 'reason': 'Confirmed Python work fits.', **changes}

    def jobs(self, count):
        """Distinct employers keep the company highlight review out of these checks."""
        return [self.s.action('job', {
            **self.first, 'id': None, 'url': f'https://other-{index}.example.test/role',
            'employer': f'Fictional Employer {index}',
        }) for index in range(count)]

    def review(self, jobs, picks):
        return shortlist.review(self.w.read(), self.profile, jobs, picks)

    def test_completion_requires_and_returns_the_shortlist_to_present(self):
        run_id = self.start()
        self.record(run_id)
        self.logo(run_id)
        scope = {'workspace_id': self.w.workspace_id, 'profile_id': self.profile['id'],
                 'research_id': run_id, 'job_ids': [self.first['id']]}
        with self.assertRaisesRegex(ValueError, 'at most 5 varied roles'):
            self.s.action('company-research-complete', scope)
        before = self.w.read()
        result = self.s.action('company-research-complete',
                               {**scope, 'shortlist': [self.pick(self.first, ' Backend   engineering ')]})
        self.assertTrue(result['completion']['ready'])
        self.assertEqual(result['shortlist'], [{
            'job_id': self.first['id'], 'title': self.first['title'], 'employer': self.first['employer'],
            'location': self.first['location'], 'url': self.first['url'],
            'salary': self.first['salary'], 'role_type': 'Backend engineering', 'reason': 'Confirmed Python work fits.',
        }])
        self.assertEqual(self.w.read(), before)
        self.assertEqual(self.s.action('company-research-complete', {**scope, 'shortlist': []})['shortlist'], [])

    def test_a_sixth_role_is_refused_even_when_every_role_type_differs(self):
        jobs = self.jobs(6)
        picks = [self.pick(job, f'Type {index}') for index, job in enumerate(jobs)]
        self.assertEqual(len(self.review(jobs, picks[:5])), 5)
        with self.assertRaisesRegex(ValueError, 'at most 5 roles for the whole search'):
            self.review(jobs, picks)

    def test_a_third_role_of_one_type_is_refused(self):
        jobs = self.jobs(3)
        self.assertEqual(len(self.review(jobs, [
            self.pick(jobs[0], 'Backend'), self.pick(jobs[1], 'backend'), self.pick(jobs[2], 'Data'),
        ])), 3)
        with self.assertRaisesRegex(ValueError, 'at most 2 roles of the same role type'):
            self.review(jobs, [self.pick(job, role_type) for job, role_type in
                               zip(jobs, ('Backend', 'backend', ' BACKEND '))])

    def test_entries_must_be_distinct_checked_available_and_explained(self):
        first, second = self.jobs(2)
        closed = self.s.action('job', {**self.first, 'id': None, 'availability': 'closed',
                                       'url': 'https://closed.example.test/role', 'employer': 'Closed Employer'})
        mirror = self.role('mirror', requisition='first')
        submitted = self.role('sent', submitted_on='2026-01-01')
        valid = self.pick(first, 'Backend')
        for picks, message in (
            ('bad', 'at most 5'),
            ([{'job_id': first['id']}], 'needs a job_id'),
            ([{**valid, 'extra': True}], 'needs a job_id'),
            ([{**valid, 'job_id': []}], 'only checked job IDs'),
            ([self.pick(second, 'Data')], 'only checked job IDs'),
            ([{**valid, 'reason': ' '}], 'fit reason'),
            ([{**valid, 'reason': 'x' * 241}], 'fit reason'),
            ([{**valid, 'role_type': None}], 'role type'),
            ([valid, {**valid, 'role_type': 'Data'}], 'same vacancy'),
            ([self.pick(self.first, 'Backend'), self.pick(mirror, 'Data')], 'same vacancy'),
            ([self.pick(closed, 'Backend')], 'unavailable or conflicts'),
            ([self.pick(submitted, 'Backend')], 'unavailable or conflicts'),
        ):
            with self.subTest(message=message, picks=picks), self.assertRaisesRegex(ValueError, message):
                self.review([first, self.first, mirror, closed, submitted], picks)

    def test_the_protected_api_refuses_a_longer_list(self):
        run_id = self.start()
        jobs = self.jobs(6)
        with server(self.s, 0) as http:
            thread = threading.Thread(target=http.serve_forever, daemon=True)
            thread.start()
            try:
                origin = f'http://127.0.0.1:{http.server_port}'
                with urlopen(origin + '/api/state', timeout=3) as response:
                    token = json.load(response)['token']
                body = json.dumps({
                    'workspace_id': self.w.workspace_id, 'profile_id': self.profile['id'], 'research_id': run_id,
                    'job_ids': [job['id'] for job in jobs],
                    'shortlist': [self.pick(job, f'Type {index}') for index, job in enumerate(jobs)],
                }).encode()
                request = Request(origin + '/api/company-research-complete', data=body, headers={
                    'Origin': origin, 'Content-Type': 'application/json', 'X-Workspace-Token': token})
                with self.assertRaises(HTTPError) as refused:
                    urlopen(request, timeout=3)
                with refused.exception as response:
                    self.assertEqual(response.code, 400)
                    self.assertIn('at most 5 roles', json.load(response)['error'])
            finally:
                http.shutdown()
                thread.join(3)

    def test_discovery_shortlists_fitting_roles_and_keeps_every_import(self):
        root = 'https://example.test/careers'
        profile = self.s.action('profile', {
            'name': 'Varied roles', 'roles': ['Engineer', 'Analyst', 'Manager'], 'hard': ['locations'],
            'include_unknown': True, 'include_stretch': True,
        })
        names = ['Account Executive', *['Software Engineer'] * 5, 'Systems Analyst', 'Product Manager', 'Data Engineer']
        listings = [{**self.first, 'id': None, 'title': title, 'employer': f'Fictional Employer {index}',
                     'url': f'{root}/{index}'} for index, title in enumerate(names)]
        page = {'url': root, 'title': 'Careers', 'text': 'Fictional careers page.', 'links': [], 'jobs': listings}
        with patch.object(Fetch, 'page', side_effect=lambda url, **_: ('http', page)):
            self.s.action('discovery-start', {'profile_id': profile['id'], 'urls': [root]})
            result = self.s.discovery.wait()
        self.assertEqual(result['status'], 'complete', result)
        self.assertEqual(sorted(titles(result['jobs'])), [
            'Data Engineer', 'Product Manager', 'Software Engineer', 'Software Engineer', 'Systems Analyst',
        ])
        self.assertEqual(len(result['sources'][0]['job_ids']), len(names))
        self.assertEqual(result['new_job_count'], len(names))

    def test_discovery_without_a_selected_profile_still_applies_the_workspace_floor(self):
        self.s.action('workspace-settings', {'salary_floor': {'minimum': 3000, 'currency': 'CAD', 'period': 'month'}})
        root = 'https://example.test/careers'
        jobs = [{**self.first, 'id': None, 'url': f'{root}/{amount}', 'title': f'Engineer {amount}',
                 'salary': {'min': amount, 'max': ceiling, 'basis': 'gross_base', 'currency': 'CAD', 'period': 'month'}}
                for amount, ceiling in ((2100, 2900), (2500, 4000), (3000, 3000))]
        page = {'url': root, 'title': 'Careers', 'text': 'Fictional roles.', 'links': [], 'jobs': jobs}
        with patch.object(Fetch, 'page', return_value=('http', page)):
            self.s.action('discovery-start', {'urls': [root]})
            result = self.s.discovery.wait()
        self.assertEqual(result['status'], 'complete', result)
        self.assertEqual(len(result['sources'][0]['job_ids']), 3)
        self.assertEqual(sorted(titles(result['jobs'])), ['Engineer 2500', 'Engineer 3000'])


if __name__ == '__main__':
    unittest.main()
