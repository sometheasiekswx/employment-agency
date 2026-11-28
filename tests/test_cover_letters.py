import io
import tempfile
import unittest
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest.mock import patch

from docx import Document
from pypdf import PdfReader

import agent_fixture
from employment_agency import packages
from employment_agency.agent_website import Help, Website


class CoverLetterTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        config = patch.dict('os.environ', {'EA_CONFIG_HOME': str(root / 'config')})
        config.start()
        self.addCleanup(config.stop)
        self.service, self.job, self.profile = agent_fixture.service(root / 'workspace')
        self.w = self.service.w
        self.addCleanup(self.w.close)
        self.args = {'job_id': self.job['id'], 'profile_id': self.profile['id']}
        self.fact_id = self.w.read()['facts'][0]['id']
        self.letter = {
            'paragraphs': [
                'I am applying to develop Python APIs at Fictional Systems. Your team also needs integration tests.',
                'At Example Labs, I built Python APIs. I wrote automated integration tests for them, work I could bring to this role.',
                'Thank you for considering my application. I would welcome a conversation about your services.',
            ],
            'fact_ids': [self.fact_id],
        }

    def configure(self):
        self.service.action('workspace-settings', {'combine_application_pdfs': True, 'require_tailored_cover_letter': True})

    def pages(self, app, role):
        path = packages.path_for(self.w.path, app, role)
        return [page.extract_text() for page in PdfReader(path).pages]

    def test_agent_authored_letter_and_exact_portable_attachment(self):
        self.configure()
        app = self.service.action('agent-package', {**self.args, 'selection': {'fact_ids': [self.fact_id]},
                                                    'cover_letter': self.letter})
        pdf = packages.path_for(self.w.path, app, 'application.pdf')
        self.assertEqual(self.pages(app, 'application.pdf'), self.pages(app, 'resume.pdf') + self.pages(app, 'cover-letter.pdf'))
        word = Document(packages.path_for(self.w.path, app, 'cover-letter.docx'))
        for paragraph in self.letter['paragraphs']:
            self.assertIn(paragraph, [p.text for p in word.paragraphs if p.style.name == 'Normal'])
        self.assertNotIn('List Bullet', [p.style.name for p in word.paragraphs])
        message = BytesParser(policy=policy.default).parsebytes(packages.path_for(self.w.path, app, 'application.eml').read_bytes())
        attachment, = message.iter_attachments()
        self.assertEqual(attachment.get_filename(), pdf.name)
        self.assertEqual(attachment.get_payload(decode=True), pdf.read_bytes())
        packages.check_submission_version(self.w.path, app, self.job, self.w.read()['facts'])

    def test_old_and_insufficient_drafts_stay_unfinished_until_rewritten(self):
        old = self.service.action('local-package', self.args)
        before = packages.path_for(self.w.path, old, 'cover-letter.pdf').read_bytes()
        self.configure()
        working = self.service.action('local-package', self.args)
        for draft in (old, working):
            with self.assertRaisesRegex(ValueError, 'Cover letter needs revision'):
                self.service.action('self-application-start', {'job_id': self.job['id'], 'application_id': draft['id'],
                                                               'request_key': 'without-finished-letter'})
        editor = self.service.action('document-editor', {'id': working['id'], 'document': 'cover-letter'})
        opening = next(i for i, b in enumerate(editor['blocks']) if b[1].startswith('Dear '))
        closing = next(i for i, b in enumerate(editor['blocks']) if b[1] == 'Kind regards,')
        blocks = editor['blocks'][:opening + 1] + [['text', p] for p in self.letter['paragraphs']] + editor['blocks'][closing:]
        revised = self.service.action('save-document', {**editor, 'blocks': blocks})
        self.assertNotEqual(revised['id'], working['id'])
        packages.check_submission_version(self.w.path, revised, self.job, self.w.read()['facts'])
        self.assertEqual(self.pages(revised, 'application.pdf'), self.pages(revised, 'resume.pdf') + self.pages(revised, 'cover-letter.pdf'))
        self.assertEqual(packages.path_for(self.w.path, old, 'cover-letter.pdf').read_bytes(), before)

    def test_rejects_unsupported_evidence_and_list_style_before_creating_version(self):
        self.configure()
        for changes in ({'fact_ids': ['unconfirmed']}, {'paragraphs': ['Only one paragraph.']},
                        {'paragraphs': [self.letter['paragraphs'][0], '• A bullet.', self.letter['paragraphs'][2]]},
                        {'paragraphs': [self.letter['paragraphs'][0], 'I built an API — it ran locally. I tested it.', self.letter['paragraphs'][2]]}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.service.action('local-package', {**self.args, 'cover_letter': {**self.letter, **changes}})
        self.assertEqual(self.w.read()['applications'], [])

    def test_replacing_a_letters_example_does_not_carry_over_its_previous_fact_ids(self):
        self.configure()
        original = self.service.action('local-package', {**self.args, 'cover_letter': self.letter})
        editor = self.service.action('document-editor', {'id': original['id'], 'document': 'cover-letter'})
        for block in editor['blocks']:
            if block[1] == self.letter['paragraphs'][1]:
                block[1] = 'At Example Labs, I designed aircraft wings. I supervised a flight testing team.'
        edited = self.service.action('save-document', editor)
        with self.assertRaisesRegex(ValueError, 'Cover letter needs revision'):
            packages.check_submission_version(self.w.path, edited, self.job, self.w.read()['facts'])
        packages.check_submission_version(self.w.path, original, self.job, self.w.read()['facts'])

    def test_editing_the_greeting_keeps_the_authors_citations_for_an_unchanged_body(self):
        self.configure()
        letter = {**self.letter, 'paragraphs': list(self.letter['paragraphs'])}
        letter['paragraphs'][1] = 'I implemented interfaces for our services. I checked them with integration coverage.'
        original = self.service.action('local-package', {**self.args, 'cover_letter': letter})
        editor = self.service.action('document-editor', {'id': original['id'], 'document': 'cover-letter'})
        for block in editor['blocks']:
            if block[1].startswith('Dear '):
                block[1] = 'Dear Engineering Team,'
        edited = self.service.action('save-document', editor)
        packages.check_submission_version(self.w.path, edited, self.job, self.w.read()['facts'])

    def test_offline_preparation_can_use_related_work_without_a_writer(self):
        self.configure()
        extra = self.service.action('fact', {'text': 'Wrote Python integration tests for data services.',
                                             'category': 'experience', 'association': 'Example Labs'})
        self.service.action('confirm', {'id': extra['id']})
        app = self.service.action('local-package', self.args)
        packages.check_submission_version(self.w.path, app, self.job, self.w.read()['facts'])
        [letter] = self.pages(app, 'cover-letter.pdf')
        self.assertIn('Python APIs', letter)
        self.assertIn('I also', letter)
        self.assertNotIn('—', letter)

    def test_form_sends_exact_named_documents_and_packet(self):
        documents = {role: {'role': role} for role in ('resume.pdf', 'cover-letter.pdf', 'application.pdf')}
        def field(name, label):
            return {'type': 'file', 'name': name, 'label': label, 'value': '', 'accept': '.pdf', 'visible': True, 'multiple': False}
        for labels, expected in [
            ([('letter', 'Cover letter'), ('cv', 'Résumé')], [('cv', 'resume.pdf'), ('letter', 'cover-letter.pdf')]),
            ([('upload', 'CV and cover letter (one PDF)')], [('upload', 'application.pdf')]),
            ([('upload', 'CV and cover letter (PDF or DOCX)')], [('upload', 'application.pdf')]),
            ([('upload', 'Upload your résumé or cover letter (PDF or Word)')], [('upload', 'resume.pdf')]),
            ([('cv', 'CV (no cover letter)')], [('cv', 'resume.pdf')]),
            ([('upload', 'Application PDF')], [('upload', 'application.pdf')]),
            ([('cv', 'CV only')], [('cv', 'resume.pdf')]),
        ]:
            with self.subTest(labels=labels):
                _, uploads, _ = Website.values({'fields': [field(*pair) for pair in labels]}, {}, documents, {}, [])
                self.assertEqual([(name, doc['role']) for name, doc in uploads], expected)
        for label in ('Portfolio (not a CV)', 'References (do not upload a cover letter)',
                      'Do not upload a CV and cover letter', 'CV and cover letter as separate files'):
            with self.subTest(label=label), self.assertRaises(Help):
                Website.values({'fields': [field('other', label)]}, {}, documents, {}, [])

    def test_every_resume_page_precedes_the_first_letter_page(self):
        from reportlab.pdfgen.canvas import Canvas

        def pdf(*page_labels):
            out = io.BytesIO()
            canvas = Canvas(out)
            for label in page_labels:
                canvas.drawString(100, 700, label)
                canvas.showPage()
            canvas.save()
            return out.getvalue()

        files = {'resume.pdf': pdf('Resume one', 'Resume two'), 'cover-letter.pdf': pdf('Letter')}
        packages.validate(files, {'resume_pages': 2, 'cover_letter_pages': 1, 'combine_application_pdfs': True})
        pages = PdfReader(io.BytesIO(files['application.pdf'])).pages
        self.assertEqual([p.extract_text().strip() for p in pages], ['Resume one', 'Resume two', 'Letter'])
