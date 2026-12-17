"""Research salary provenance, ingestion and profile-wide minimums."""
import json
from unittest import TestCase
from zipfile import ZipFile

from employment_agency import application_context, matching, salaries, sources
from employment_agency.service import salary_record
import test_workflow


class SalaryResearch(TestCase):
    def setUp(self):
        self.band = {'min': 2000, 'max': 2500, 'currency': 'CAD', 'period': 'month', 'basis': 'gross_base'}
        self.evidence = {'sources': ['https://employer.example.test/related-vacancy'], 'as_of': '2025-03-01',
                         'confidence': 'medium', 'reason': 'Same city, experience level and scope.'}

    def test_estimates_require_real_amounts_dated_sources_and_an_explanation(self):
        self.assertEqual(salary_record(dict(self.band, estimate=self.evidence))['estimate'], self.evidence)
        for changes in ({'as_of': '2099-01-01'}, {'sources': []}, {'sources': ['unsupported']},
                        {'reason': ''}, {'confidence': 'certain'}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                salary_record(dict(self.band, estimate=self.evidence | changes))
        for changes in ({'min': 0}, {'max': 1800}, {'currency': '~CAD'}, {'period': 'unknown'}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                salary_record(self.band | changes | {'estimate': self.evidence})
        with self.assertRaises(ValueError):
            salary_record(self.band | {'estimate': None})
        self.assertFalse(salaries.research_problem(self.band))
        self.assertTrue(salaries.research_problem({}))

    def test_published_and_researched_ranges_can_cross_the_minimum(self):
        limit = {'minimum': 2000, 'currency':'CAD', 'period':'month'}
        for metadata in ({}, {'estimate': self.evidence}):
            band = self.band | metadata
            self.assertFalse(salaries.minimum_conflict(band, limit))
            self.assertFalse(salaries.minimum_conflict(band | {'min': 1999}, limit))
            self.assertFalse(salaries.minimum_conflict(band | {'max': 2000}, limit))
            self.assertTrue(salaries.minimum_conflict(band | {'min': 1800, 'max': 2000}, limit))
            self.assertTrue(salaries.minimum_conflict(band | {'min': 1800, 'max': 1999}, limit))
            self.assertFalse(salaries.minimum_conflict(band | {'min': 18000, 'max': 24001, 'period': 'year'}, limit))
            self.assertTrue(salaries.minimum_conflict(band | {'min': 18000, 'max': 24000, 'period': 'year'}, limit))
            self.assertTrue(salaries.minimum_conflict(band | {'currency': 'EUR'}, limit))
            converted = band | {'currency': 'EUR', 'conversion': {'currency': 'CAD', 'rate': 1.5,
                                 'source':'https://rates.example.test/history', 'as_of':'2025-03-01'}}
            self.assertFalse(salaries.minimum_conflict(converted, limit))
            self.assertTrue(salaries.minimum_conflict(converted | {'currency': ''}, limit))
            with self.assertRaises(ValueError):
                salary_record(converted | {'currency': ''})
            self.assertFalse(salaries.minimum_conflict(converted | {'min': 1000, 'max': 1400}, limit))
            self.assertTrue(salaries.minimum_conflict(converted | {'min': 1000, 'max': 1300}, limit))
            self.assertTrue(salaries.minimum_conflict(band | {'basis': 'net'}, limit))

    def test_one_sided_published_amounts_use_only_the_available_bound(self):
        limit = {'minimum': 2000, 'currency': 'CAD', 'period': 'month'}
        self.assertFalse(salaries.minimum_conflict(self.band | {'min': 0}, limit))
        self.assertEqual(salaries.minimum_conflict(self.band | {'min': 0, 'max': 2000}, limit),
                         'Advertised maximum does not exceed private minimum')
        self.assertFalse(salaries.minimum_conflict(self.band | {'max': 0}, limit))
        self.assertTrue(salaries.minimum_conflict(self.band | {'max': 0, 'min': 1999}, limit))

    def test_pay_that_passes_only_through_its_upper_bound_is_flagged(self):
        limit = {'minimum': 2000, 'currency': 'CAD', 'period': 'month'}
        for salary, uncertain in ((self.band, False), (self.band | {'min': 1999}, True),
                                  (self.band | {'min': 0}, True), (self.band | {'max': 0}, False),
                                  (self.band | {'min': 1800, 'max': 2000}, False),
                                  (self.band | {'min': 1800, 'max': 1999}, False)):
            with self.subTest(salary=salary):
                self.assertEqual(salaries.minimum_uncertain(salary, limit), uncertain)
                self.assertFalse(uncertain and salaries.minimum_conflict(salary, limit))
        self.assertFalse(salaries.minimum_uncertain(self.band | {'min': 1999}, {}))
        profile = {'minimum': 1500, 'currency': 'CAD', 'period': 'month',
                   'workspace_salary_floor': limit}
        job = {'title': 'Engineer', 'salary': self.band | {'min': 1800}}
        self.assertEqual(matching.match(job, profile, [])['salary_notes'], [salaries.MINIMUM_UNCERTAIN])
        self.assertEqual(matching.match(job | {'salary': self.band}, profile, [])['salary_notes'], [])
        self.assertEqual(matching.match(job, profile | {'workspace_salary_floor': {}}, [])['salary_notes'], [])
        short = job | {'salary': self.band | {'min': 1200, 'max': 1800}}
        self.assertEqual(matching.constraints(short, profile)[0], ['Advertised maximum below private minimum'])
        self.assertEqual(matching.constraints(short, profile | {'minimum': 0})[0],
                         ['Advertised maximum below private minimum'])

    def test_scrapers_keep_employer_pay_and_ignore_third_party_predictions(self):
        info = {'baseSalary': {'currency': 'CAD', 'value': {'minValue': '2000', 'maxValue': 2500,
                                                          'unitText': 'MONTH'}}}
        url = 'https://example.test/role'
        actual = sources.structured_job(info, url)['salary']
        self.assertEqual(actual, self.band | {'basis': ''})
        self.assertNotIn('salary', sources.structured_job({'estimatedSalary': info['baseSalary']}, url))
        self.assertEqual(sources.lever_salary({'salaryRange': {
            'min': 100, 'max': 125, 'currency': 'CAD', 'interval':'per-hour'}})['salary']['min'], 100)
        self.assertEqual(salaries.schema_base_salary({'currency': 'CAD', 'value': {'value': 2200, 'unitText':'MONTH'}})['salary']['min'], 2200)
        self.assertFalse(salaries.schema_base_salary({'currency':'CAD','value':{'value':'negotiable'}}))


class SalaryWorkspace(TestCase):
    setUp = test_workflow.Workflow.setUp
    tearDown = test_workflow.Workflow.tearDown
    seed = test_workflow.Workflow.seed

    def test_workspace_floor_applies_to_existing_and_new_profiles_and_survives_reopen(self):
        _, profile, job = self.seed()
        floor = {'minimum': 2400, 'currency': 'CAD', 'period': 'month'}
        self.s.action('workspace-settings', {'salary_floor': floor})
        self.s.action('profile', {'name': 'New profile', 'minimum': 0, 'include_unknown': True})
        for p in self.w.read()['profiles']:
            self.assertEqual(p['workspace_salary_floor'], floor)
            self.assertTrue(matching.constraints(job, p)[0])
        actual = {'min': 2400, 'max': 2600, 'currency': 'CAD', 'period': 'month', 'basis':'gross_base'}
        row = self.s.action('job-salary', {'job_id': job['id'], 'salary': actual})
        self.assertFalse(matching.constraints(job | row, self.w.read()['profiles'][0])[0])
        self.assertNotIn('workspace_salary_floor', (self.w.path/'state.json').read_text())
        with ZipFile(self.w.export(self.w.path.parent/'salary-backup.zip')) as backup:
            self.assertFalse(any('workspace_salary_floor' in p for p in json.loads(backup.read('state.json'))['profiles']))
            self.assertEqual(json.loads(backup.read('workspace.json'))['salary_floor'], floor)
        with self.assertRaises(ValueError):
            self.s.action('workspace-settings', {'salary_floor': floor | {'minimum': -1}})
        self.w.close()
        from employment_agency.store import Workspace
        from employment_agency.service import Service
        self.w = Workspace(self.w.path)
        self.s = Service(self.w)
        state = self.w.read()
        self.assertEqual(state['profiles'][0]['workspace_salary_floor'], floor)
        context = application_context.role_context(self.s, state, state['jobs'][0], profile_id=profile['id'])
        self.assertNotIn('workspace_salary_floor', context['profile'])
        self.assertNotIn('minimum', context['profile'])
        self.assertEqual(context['assessment']['salary_notes'], [])
        crossing = actual | {'min': 2000, 'max': 2600}
        self.s.action('job-salary', {'job_id': job['id'], 'salary': crossing, 'expected_salary': actual})
        state = self.w.read()
        context = application_context.role_context(self.s, state, state['jobs'][0], profile_id=profile['id'])
        self.assertEqual(context['assessment']['salary_notes'], [salaries.MINIMUM_UNCERTAIN])
        self.assertEqual(context['assessment']['hard_conflicts'], [])
        self.assertNotIn('2400', json.dumps(context['assessment']['salary_notes']))

    def test_discovery_refresh_preserves_an_estimate_until_the_employer_publishes_pay(self):
        _, _, job = self.seed()
        salary = {'min': 3000, 'max': 3200, 'currency': 'CAD', 'period': 'month', 'basis': 'gross_base'}
        estimate = salary | {'estimate': {'as_of': '2025-03-01', 'sources':['https://example.test/pay'],
                                           'confidence':'medium', 'reason':'Same city and role.'}}
        self.s.action('job-salary', {'job_id': job['id'], 'salary': estimate})
        self.s.import_discovery([job | {'salary': {}}])
        self.assertEqual(self.w.read()['jobs'][0]['salary'], estimate)
        self.s.import_discovery([job | {'salary': salary}])
        self.assertEqual(self.w.read()['jobs'][0]['salary'], salary)
        self.s.import_discovery([job | {'salary': {}}])
        self.assertEqual(self.w.read()['jobs'][0]['salary'], salary)
