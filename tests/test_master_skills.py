"""The master's skills placeholder lists confirmed skill names the vacancy asks for, once each."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from employment_agency import documents, master, matching

TECHNICAL = r'\textbf{Technical:} Python, TypeScript, Docker, AWS, [add relevant skills]\\'
MASTER = '\n'.join([
    r'\documentclass{article}', r'\begin{document}', r'\section{Profile}',
    'A fictional platform engineer.', r'\section{Key Skills}', TECHNICAL, r'\end{document}', ''])


def skill(text, **source):
    return {'id': 'fact-' + text, 'text': text, 'category': 'skill', 'confirmed': True, 'retired': False,
            'conflict': False, 'source': source or {'name': 'User supplied note'}}


def quick(text):
    """The requirement text saved as-is by "I have this skill"."""
    return skill(text, name=matching.USER_CONFIRMED_SKILL_SOURCE)


def vacancy(description, *requirements):
    return {'title': 'Platform Engineer', 'employer': 'Fictional Systems', 'location': 'Toronto',
            'description': description, 'requirements': list(requirements)}


class MasterSkills(unittest.TestCase):
    def added(self, job, facts, tex=MASTER):
        return master.relevant_skills(tex, job, facts)

    def test_names_match_whole_terms_not_substrings(self):
        facts = [skill('Go'), skill('SOLID'), skill('Java'), skill('C'), skill('Node')]
        unrelated = vacancy(
            'A good team serving government clients, ready to go further. A solid understanding of '
            'testing matters. JavaScript and Node.js on the front end, C++ in the engine.')
        self.assertEqual(self.added(unrelated, facts), [])
        self.assertEqual(self.added(vacancy('Go-To-Market planning for C-level sponsors.'), facts), [])
        named = vacancy('Services are written in Go, C and Java (Node tooling). We follow SOLID principles.')
        self.assertEqual(self.added(named, facts), ['Go', 'SOLID', 'Java', 'C', 'Node'])

    def test_longer_names_match_in_any_case_across_line_breaks(self):
        facts = [skill('Javascript'), skill('Machine learning'), skill('c#'), skill('Kubernetes')]
        job = vacancy('JavaScript services on a Kubernetes-native platform.', 'Applied machine\nlearning', 'C# tooling')
        self.assertEqual(self.added(job, facts), ['Javascript', 'Machine learning', 'c#', 'Kubernetes'])

    def test_names_are_not_repeated_from_the_line_or_each_other(self):
        facts = [skill('python, typescript'), skill('Docker and AWS'), skill('JavaScript'), skill('Javascript'),
                 skill('networking'), skill('Networking'), skill('Kubernetes'), skill('kubernetes, Terraform'),
                 skill('NodeJS'), skill('Node.js')]
        job = vacancy('Python, TypeScript and JavaScript services on Docker, AWS and Kubernetes with Terraform. '
                      'Networking and Node.js (NodeJS) matter.')
        self.assertEqual(self.added(job, facts), ['JavaScript', 'networking', 'Kubernetes', 'Terraform', 'NodeJS'])

    def test_the_placeholder_section_counts_whatever_its_heading_and_separators(self):
        tex = '\n'.join([
            r'\documentclass{article}', r'\begin{document}', r'\section{Profile}', 'A fictional platform engineer.',
            r'\section{Technologies}', r'\textbf{Languages:} Python \textbullet{} Go $\cdot$ SQL\\',
            r'% Kubernetes, once listed here', r'\textbf{Tools:} Docker, [add relevant skills]\\',
            r'\section{Experience}', 'Built fictional services with Terraform.',
            r'\section*{Platforms}', r'\textbf{Cloud:} AWS, [add relevant skills]\\', r'\end{document}', ''])
        # Imported from the master as experience, so no skill fact holds these lines.
        facts = [skill('Go'), skill('SQL'), skill('Kubernetes'), skill('Terraform'), skill('AWS')]
        job = vacancy('Services in Go and SQL with Kubernetes on Docker and AWS, provisioned with Terraform.')
        self.assertEqual(self.added(job, facts, tex), ['Kubernetes', 'Terraform'])

    def test_ordinary_words_are_not_short_names_or_acronyms(self):
        facts = [skill('Go'), skill('C'), skill('SOLID'), skill('IT')]
        ordinary = vacancy('Go above and beyond for clients.\n- Go the extra mile. Solid understanding of testing. '
                           'It matters. Applicants at Level C, Series C funding.')
        self.assertEqual(self.added(ordinary, facts), [])
        named = vacancy('Services in Go and C, following SOLID. IT support for C users.')
        self.assertEqual(self.added(named, facts), ['Go', 'C', 'SOLID', 'IT'])

    def test_capitalised_facts_match_the_usual_spelling(self):
        facts = [skill('JAVA'), skill('GO'), skill('RUST'), skill('SOLID')]
        self.assertEqual(self.added(vacancy('Services in Java, Go and Rust. Solid testing.'), facts),
                         ['JAVA', 'GO', 'RUST'])

    def test_only_the_first_placeholder_is_filled(self):
        tex = r'Languages: Python, [add relevant skills]\\' + '\n' + r'Tools: Docker, [add relevant skills]\\'
        self.assertEqual(master.fill_skills(tex, ['Go', 'C#']),
                         r'Languages: Python, Go, C\#\\' + '\n' + r'Tools: Docker\\')

    def test_an_empty_fill_leaves_no_dangling_separator(self):
        lines = {
            'Python, Docker and [add relevant skills]': 'Python, Docker',
            'Python, Docker, and [add relevant skills]': 'Python, Docker',
            r'Python \& [add relevant skills]': 'Python',
            '[add relevant skills], Python': 'Python',
            '[add relevant skills] and Python': 'Python',
            'Python, [add relevant skills], Docker': 'Python, Docker',
        }
        for line, expected in lines.items():
            with self.subTest(line=line):
                self.assertEqual(master.fill_skills(line + r'\\', []), expected + r'\\')

    def test_skills_the_master_already_lists_are_not_repeated(self):
        tex = MASTER.replace(TECHNICAL, TECHNICAL + '\n' + r'\textbf{Delivery:} Agile delivery, Mentoring\\')
        imported = {'name': 'master/main.tex', 'master': 'master/main.tex', 'sha256': 'fictional'}
        facts = [skill('Technical: Python, TypeScript, Docker, AWS', **imported),
                 skill('Delivery: Agile delivery, Mentoring', **imported), skill('Kubernetes')]
        job = vacancy('Agile delivery of Python services on Kubernetes, with mentoring.')
        self.assertEqual(self.added(job, facts, tex), ['Kubernetes'])

    def test_prose_does_not_become_skills(self):
        sentences = [
            'Strong stakeholder, project management, and communication skills',
            'Experience shipping business, web and coding events with a focus on delivery and quality',
            'Solid understanding of systems, delivery and quality',
            'Web and mobile development',
            'Business and systems analysis',
        ]
        job = vacancy('Business, Web, coding, events, systems, delivery and quality all matter here.', *sentences)
        self.assertEqual(self.added(job, [quick(text) for text in sentences]), [])
        # The same wording typed as an ordinary skill fact is still the vacancy's sentence.
        self.assertEqual(self.added(job, [skill(text) for text in sentences]), [])
        self.assertEqual(self.added(job, [skill('I enjoy coding and events'), skill('Python (web, systems)'),
                                          skill('and quality')]), [])

    def test_quick_confirmed_requirement_counts_only_as_a_single_name(self):
        job = vacancy('Terraform, Ansible and Kubernetes run the platform.',
                      'Experience with Kubernetes', 'Terraform and Ansible')
        self.assertEqual(self.added(job, [quick('Experience with Kubernetes')]), ['Kubernetes'])
        self.assertEqual(self.added(job, [quick('Terraform and Ansible')]), [])
        # A list in the candidate's own words adds each name.
        self.assertEqual(self.added(job, [skill('Ansible, Terraform')]), ['Ansible', 'Terraform'])

    def test_alternatives_do_not_confirm_each_option(self):
        offers = [
            'Experience with one or more of Elixir, Go, Kotlin, Dart or C/C++',
            'Angular, Svelte, Vue or another listed web framework',
            'A minimum of one of the following: Golang, Scala, Javascript',
            'Languages such as Haskell and OCaml',
            'Erlang/Clojure',
        ]
        job = vacancy('Elixir, Go, Kotlin, Dart, C/C++, Angular, Svelte, Vue, Golang, Scala, Javascript, '
                      'Haskell, OCaml, Erlang, Clojure, Swift and Zig are all used here.', *offers)
        self.assertEqual(self.added(job, [quick(text) for text in offers]), [])
        self.assertEqual(self.added(job, [skill('Swift or Zig'), skill('Tools: Elixir, Go, etc.')]), [])

    def test_candidate_lists_add_each_name(self):
        facts = [skill('Terraform, Ansible and Helm'), skill('Ruby on Rails'), skill('Tools: CI/CD; Node.js'),
                 skill('Understanding of distributed systems')]
        job = vacancy('Terraform, Ansible, Helm, Ruby on Rails, CI/CD and Node.js; distributed systems at scale.')
        self.assertEqual(self.added(job, facts), [
            'Terraform', 'Ansible', 'Helm', 'Ruby on Rails', 'CI/CD', 'Node.js', 'distributed systems'])

    def test_only_usable_skill_facts_count(self):
        job = vacancy('Kubernetes, Terraform, Helm and Ansible.')
        facts = [dict(skill('Kubernetes'), confirmed=False), dict(skill('Terraform'), retired=True),
                 dict(skill('Helm'), conflict=True), dict(skill('Ansible'), category='experience')]
        self.assertEqual(self.added(job, facts), [])

    def test_render_writes_each_name_once_and_no_dangling_comma(self):
        facts = [skill('Kubernetes'), skill('C#'), skill('Docker'), quick('Elixir or Go')]
        jobs = {
            r'\textbf{Technical:} Python, TypeScript, Docker, AWS, Kubernetes, C\#\\':
                vacancy('Kubernetes and Docker platform with C# services. Elixir or Go for tooling.'),
            r'\textbf{Technical:} Python, TypeScript, Docker, AWS\\': vacancy('A good government role.'),
        }
        for line, job in jobs.items():
            with self.subTest(line=line), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                (root / 'master').mkdir()
                (root / 'master/main.tex').write_text(MASTER)
                package = root / 'package'
                documents.render(package, {'name': 'Alex Morgan'}, job, facts, {})
                compiled = ((package / 'resume.pdf').read_bytes(), 'Alex Morgan')
                with patch.object(master, 'compile_tex', return_value=compiled) as compiler:
                    master.render(root, package, job, facts[:1], facts)
                source = (package / 'resume.tex').read_text()
                self.assertIn(line, source.splitlines())
                self.assertNotIn(master.SKILLS_PLACEHOLDER, source)
                self.assertEqual(compiler.call_args.args[0], source)
                self.assertTrue(documents.intact(package))


if __name__ == '__main__':
    unittest.main()
