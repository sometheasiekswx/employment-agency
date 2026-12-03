"""An earlier application to the same posting is reported before a new one is reserved."""

from unittest import TestCase

from employment_agency import companies
import test_application_journey

BOARD = 'careers.example.test/fictional-board/job/'
EARLIER = 'https://www.' + BOARD + 'FX10ZZ01'
LATER = 'https://' + BOARD + 'FX10ZZ01'


class EquivalentListings(TestCase):
    setUp = test_application_journey.ApplicationJourney.setUp
    tearDown = test_application_journey.ApplicationJourney.tearDown
    seed = test_application_journey.ApplicationJourney.seed
    map = test_application_journey.ApplicationJourney.map
    draft = test_application_journey.ApplicationJourney.draft
    start = test_application_journey.ApplicationJourney.start
    report = test_application_journey.ApplicationJourney.report
    context = test_application_journey.ApplicationJourney.context

    def listing(self, url, **fields):
        return self.s.action('job', {**self.job, 'id': None, 'url': url, **fields})

    def submit(self, job):
        version = self.draft(job)
        self.s.action('review', {'id': version['id'], 'status': 'submitted', 'occurred_at': '2026-01-12'})
        return version

    def codes(self, job):
        return {row['code'] for row in self.context(job)['blockers']}

    def refused(self, operation, *args, **fields):
        with self.assertRaises(companies.CompanyBlocked) as refusal:
            operation(*args, **fields)
        return refusal.exception.code, str(refusal.exception)

    def test_address_ignores_only_how_the_same_page_is_written(self):
        address = companies.listing_address
        same = (LATER, 'http://' + BOARD + 'FX10ZZ01/', 'https://CAREERS.example.test:443/fictional-board/job/FX10ZZ01',
                EARLIER + '?utm_source=fictional-feed&gclid=1', ' ' + EARLIER + '/?UTM_Medium=email ',
                LATER + '?utm%5Fsource=fictional-feed')
        for url in same:
            with self.subTest(same=url):
                self.assertEqual(address(url), address(EARLIER))
        different = ('https://' + BOARD + 'FX20ZZ02', 'https://' + BOARD + 'fx10zz01', LATER + '?gh_jid=7',
                     LATER + '?utm_source=feed&gh_jid=7', LATER + '#/role/2', LATER + '/apply',
                     'https://jobs.example.test/fictional-board/job/FX10ZZ01',
                     'https://www2.' + BOARD + 'FX10ZZ01', 'https://careers.example.test:8443/fictional-board/job/FX10ZZ01')
        for url in different:
            with self.subTest(different=url):
                self.assertNotEqual(address(url), address(EARLIER))
        self.assertEqual(address(LATER + '?gh_jid=7&fbclid=2'), address(EARLIER + '?gh_jid=7'))
        for value in ('', None, 'mailto:jobs@example.test', 'not an address', 'https://[invalid', ['list']):
            with self.subTest(unusable=value):
                self.assertIsNone(address(value))

    def test_bare_host_listing_reports_the_unlinked_earlier_submission_and_cannot_start(self):
        earlier = self.listing(EARLIER)
        self.submit(earlier)
        later = self.listing(LATER, employer='Fictional Systems Co., Ltd.')
        link = self.map(later)
        version = self.draft(later)
        before = self.w.read()
        self.assertIsNone(companies.employer_link(before, earlier['id']))

        role = self.context(later)
        self.assertEqual(role['job']['prior_application'], 'none')
        self.assertEqual(role['equivalent_listings'], [{
            'id': earlier['id'], 'title': earlier['title'], 'url': EARLIER, 'basis': 'url', 'submitted': True,
        }])
        blocker = next(row for row in role['blockers'] if row['code'] == 'equivalent_listing_submitted')
        self.assertEqual((blocker['code'], blocker['message']), companies.EQUIVALENT_SUBMITTED)
        self.assertNotIn('already_submitted', {row['code'] for row in role['blockers']})

        reason = (blocker['code'], blocker['message'])
        self.assertEqual(self.refused(self.start, version), reason)
        self.assertEqual(self.refused(self.s.action, 'save-job', {'id': later['id'], 'saved': True}), reason)
        self.assertEqual(self.refused(self.s.action, 'company-submission-review', {'application_id': version['id']}),
                         reason)
        projected = companies.by_id(self.s.state()['jobs'], later['id'])
        self.assertEqual(projected['application_blocker'], blocker)
        self.assertEqual(projected['pending_blocker'], blocker)

        # Reporting the match neither links the earlier employer nor changes either record.
        after = self.w.read()
        self.assertEqual(after, before)
        self.assertFalse(after.get('submission_attempts'))
        self.assertEqual(companies.employer_link(after, later['id']), link)

    def test_pending_choice_stays_listed_with_the_blocker_once_the_other_listing_is_submitted(self):
        earlier = self.listing(EARLIER)
        later = self.listing(LATER, employer='Fictional Systems Co., Ltd.')
        self.map(later)
        self.s.action('save-job', {'id': later['id'], 'saved': True})
        self.submit(earlier)
        self.assertEqual([row['role_id'] for row in self.s.action('agent-queue', {})['rows']], [later['id']])
        handoff = self.s.action('application-handoff', {'all_pending': True})
        self.assertIsNone(handoff['text'])
        code, message = companies.EQUIVALENT_SUBMITTED
        self.assertEqual(handoff['blockers'], [{'job_id': later['id'], 'code': code, 'message': message}])

    def test_both_addresses_of_one_posting_cannot_be_handed_off_together(self):
        earlier = self.listing(EARLIER)
        employer = self.map(earlier)['employer_id']
        later = self.listing(LATER)
        self.map(later, employer_id=employer)
        for job in (earlier, later):
            self.s.action('save-job', {'id': job['id'], 'saved': True})
        handoff = self.s.action('application-handoff', {'all_pending': True})
        self.assertIsNone(handoff['text'])
        self.assertEqual({row['job_id']: row['code'] for row in handoff['blockers']},
                         dict.fromkeys((earlier['id'], later['id']), 'duplicate_vacancy'))
        self.s.action('save-job', {'id': earlier['id'], 'saved': False})
        self.assertIsNotNone(self.s.action('application-handoff', {'all_pending': True})['text'])

    def test_owner_confirmation_counts_the_earlier_submission_in_the_company_allowance(self):
        earlier = self.listing(EARLIER)
        self.submit(earlier)
        later = self.listing(LATER, employer='Fictional Systems Co., Ltd.')
        link = self.map(later)
        self.assertEqual(self.context(later)['allowance'].get('submitted_vacancies', []), [])
        self.map(earlier, employer_id=link['employer_id'], same_job_id=later['id'])
        role = self.context(later)
        self.assertEqual(role['allowance']['submitted_vacancies'], [link['vacancy_id']])
        self.assertEqual(role['equivalent_listings'][0]['basis'], 'vacancy')
        codes = {row['code'] for row in role['blockers']}
        self.assertIn('already_submitted', codes)
        self.assertNotIn('equivalent_listing_submitted', codes)

    def test_earlier_submission_is_reported_before_either_employer_is_confirmed(self):
        earlier = self.listing(EARLIER + '/?utm_source=fictional-feed')
        self.submit(earlier)
        later = self.listing(LATER)
        self.assertEqual(self.codes(later) & {'equivalent_listing_submitted', 'employer_unresolved'},
                         {'equivalent_listing_submitted'})
        self.assertEqual(self.context(earlier)['equivalent_listings'], [{
            'id': later['id'], 'title': later['title'], 'url': LATER, 'basis': 'url', 'submitted': False,
        }])
        self.assertIn('already_submitted', self.codes(earlier))

    def test_different_vacancy_on_the_same_site_stays_available(self):
        earlier = self.listing(EARLIER)
        employer = self.map(earlier)['employer_id']
        self.submit(earlier)
        for url in ('https://' + BOARD + 'FX20ZZ02', LATER + '?gh_jid=7'):
            with self.subTest(url=url):
                other = self.listing(url, title='Fictional Platform Engineer')
                self.map(other, employer_id=employer)
                role = self.context(other)
                self.assertEqual(role['equivalent_listings'], [])
                self.assertEqual(role['attempts'], [])
                version = self.draft(other)
                self.assertEqual(self.context(other, version)['blockers'], [])
                attempt = self.start(version)
                self.assertEqual(attempt['status'], 'handed_off')
                self.report(attempt, outcome='not_sent', evidence='No fictional application was submitted.')

    def test_verified_equivalent_listing_keeps_its_vacancy_blocker(self):
        earlier = self.listing(EARLIER)
        employer = self.map(earlier, requisition='REQ-FX10')['employer_id']
        later = self.listing(LATER)
        self.map(later, employer_id=employer, requisition='REQ-FX10')
        version = self.draft(later)
        self.assertEqual(self.context(later, version)['blockers'], [])
        self.submit(earlier)
        role = self.context(later)
        self.assertEqual(role['equivalent_listings'], [{
            'id': earlier['id'], 'title': earlier['title'], 'url': EARLIER, 'basis': 'vacancy', 'submitted': True,
        }])
        self.assertEqual(role['allowance']['submitted_vacancies'], [role['employer_link']['vacancy_id']])
        codes = {row['code'] for row in role['blockers']}
        self.assertIn('already_submitted', codes)
        self.assertNotIn('equivalent_listing_submitted', codes)
        self.assertEqual(self.refused(self.start, version),
                         ('already_submitted', 'This vacancy is already recorded as submitted'))

    def test_earlier_submission_reaches_a_listing_verified_as_the_same_vacancy(self):
        earlier = self.listing(EARLIER)
        self.submit(earlier)
        later = self.listing(LATER)
        employer = self.map(later, requisition='REQ-FX10')['employer_id']
        reposted = self.listing('https://jobs.example.test/fictional-board/reposted')
        self.map(reposted, employer_id=employer, requisition='REQ-FX10')
        role = self.context(reposted)
        self.assertEqual({row['id']: (row['basis'], row['submitted']) for row in role['equivalent_listings']},
                         {later['id']: ('vacancy', False), earlier['id']: ('url', True)})
        self.assertIn('equivalent_listing_submitted', {row['code'] for row in role['blockers']})

    def test_open_attempt_on_an_equivalent_listing_holds_the_other_address(self):
        earlier = self.listing(EARLIER)
        employer = self.map(earlier)['employer_id']
        later = self.listing(LATER)
        self.map(later, employer_id=employer)
        held = self.start(self.draft(earlier))
        version = self.draft(later)
        role = self.context(later, version)
        self.assertEqual([attempt['id'] for attempt in role['attempts']], [held['id']])
        self.assertEqual([(row['code'], row['message']) for row in role['blockers']],
                         [companies.EQUIVALENT_IN_PROGRESS])
        self.assertEqual(self.refused(self.start, version), companies.EQUIVALENT_IN_PROGRESS)
        # The reservation itself can continue, and a pending choice is not an application start.
        self.assertEqual(self.s.action('company-submission-continue', {'id': held['id']})['id'], held['id'])
        self.assertNotIn('pending_blocker', companies.by_id(self.s.state()['jobs'], later['id']))
        self.report(held, outcome='not_sent', evidence='No fictional application was submitted.')
        self.assertEqual(self.context(later, version)['blockers'], [])
        self.report(self.start(version))
        self.assertEqual(self.refused(self.start, self.draft(earlier)), companies.EQUIVALENT_SUBMITTED)

    def test_research_does_not_suggest_another_address_for_a_submitted_posting(self):
        earlier = self.listing(EARLIER)
        self.map(earlier)
        self.submit(earlier)
        later = self.listing(LATER)
        other = self.listing('https://' + BOARD + 'FX20ZZ02', title='Fictional Platform Engineer')
        self.assertEqual(companies.posting_keys({'url': LATER}),
                         companies.posting_keys({'url': EARLIER + '/?utm_source=fictional-feed'}))
        params = {'profile_id': self.profile['id'], 'job_ids': [later['id'], other['id']]}
        suggested = {row['job']['id'] for group in self.s.action('company-research', params)['companies']
                     for row in group['roles']}
        self.assertEqual(suggested, {other['id']})
