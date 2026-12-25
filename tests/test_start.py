"""Source launcher checks. Never install into or open the caller's real environment."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import start
import run_release


class SourceLauncher(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.checkout = self.root / 'software'
        self.checkout.mkdir()
        self.career = self.root / 'private career'
        root = patch.object(start, 'ROOT', self.checkout)
        root.start()
        self.addCleanup(root.stop)

    def test_workspace_must_be_separate_and_new_empty_or_live(self):
        self.assertEqual(start.select_workspace(str(self.career)), (self.career, True))
        self.assertFalse(self.career.exists())
        self.career.mkdir()
        self.assertEqual(start.select_workspace(str(self.career)), (self.career, True))
        for path in (' ', str(self.checkout), str(self.checkout / 'personal')):
            with self.assertRaises(ValueError):
                start.select_workspace(path)
        if os.name != 'nt':
            alias = self.root / 'alias'
            alias.symlink_to(self.checkout, target_is_directory=True)
            with self.assertRaises(ValueError):
                start.select_workspace(str(alias / 'career'))
        (self.career / 'leave alone').touch()
        with self.assertRaisesRegex(ValueError, 'empty folder'):
            start.select_workspace(str(self.career))
        (self.career / 'state.json').touch()
        with self.assertRaisesRegex(ValueError, 'restore-snapshot'):
            start.select_workspace(str(self.career))
        (self.career / 'workspace.sqlite3').touch()
        self.assertEqual(start.select_workspace(str(self.career)), (self.career, False))

    def test_prerequisites_explain_missing_or_old_node(self):
        with patch('shutil.which', return_value=None), self.assertRaisesRegex(ValueError, 'Node.js 24'):
            start.prerequisites()
        with patch('shutil.which', side_effect=['node', 'npm']), \
                patch('subprocess.check_output', return_value='v20.10.0\n'), \
                self.assertRaisesRegex(ValueError, 'v20.10.0'):
            start.prerequisites()

    def test_cli_rejects_bad_port_before_setup_or_data_creation(self):
        result = subprocess.run([sys.executable, str(Path(start.__file__)), '--workspace',
                                 str(self.career), '--port', '65536'], capture_output=True, text=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn('--port', result.stderr)
        self.assertFalse(self.career.exists())

    def test_source_setup_stops_if_the_existing_database_disappears(self):
        self.career.mkdir()
        database = self.career / 'workspace.sqlite3'
        database.touch()
        with patch.object(sys, 'argv', ['start.py', '--workspace', str(self.career)]), \
                patch.object(start, 'ENV', self.checkout / '.venv'), \
                patch.object(start, 'build_signature', return_value='new'), \
                patch.object(start, 'prerequisites', return_value='npm'), \
                patch.object(start, 'install', side_effect=lambda *_: database.unlink()), \
                patch('subprocess.run', side_effect=AssertionError('Reinitialized missing workspace')), \
                self.assertRaises(SystemExit) as error:
            start.main()
        self.assertEqual(error.exception.code, 2)
        self.assertFalse(database.exists())

    def test_completed_setup_requires_a_working_virtual_environment(self):
        env = self.checkout / '.venv'
        env.mkdir()
        python = env / 'python'
        python.touch()
        stamp = env / 'agency-build'
        stamp.write_text('ready')
        index = self.checkout / 'index.html'
        index.touch()
        with patch.multiple(start, ENV=env, PYTHON=python, STAMP=stamp, INDEX=index), \
                patch.object(start, 'build_signature', return_value='ready'), \
                patch.object(sys, 'argv', ['start.py', '--workspace', str(self.career)]), \
                patch('subprocess.run', side_effect=AssertionError('Used interpreter without pyvenv.cfg')), \
                self.assertRaises(SystemExit) as error:
            start.main()
        self.assertEqual(error.exception.code, 2)
        self.assertFalse(self.career.exists())

    def test_bootstrap_failure_leaves_no_success_stamp_or_workspace(self):
        env = self.checkout / '.venv'
        env.mkdir()
        (env / 'pyvenv.cfg').touch()
        python = env / 'python'
        python.touch()
        stamp = env / 'agency-build'
        stamp.write_text('previous')
        with patch.multiple(start, ENV=env, PYTHON=python, STAMP=stamp), \
                patch('subprocess.run', side_effect=[subprocess.CompletedProcess([], 0),
                                                    subprocess.CalledProcessError(1, 'npm')]) as run, \
                self.assertRaises(subprocess.CalledProcessError):
            start.install('npm', 'new')
        self.assertIn('--ignore-scripts', run.call_args.args[0])
        self.assertFalse(stamp.exists())
        self.assertFalse(self.career.exists())

    def test_retry_resumes_only_completed_stages_with_matching_inputs_and_outputs(self):
        env = self.checkout / '.venv'
        env.mkdir()
        (env / 'pyvenv.cfg').touch()
        python = env / 'python'
        python.touch()
        stamp = env / 'agency-build'
        pending = env / 'agency-installing'
        modules = self.checkout / 'frontend/node_modules'
        next_cli = modules / 'next/dist/bin/next'
        next_cli.parent.mkdir(parents=True)
        index = self.checkout / 'index.html'
        completed = subprocess.CompletedProcess([], 0)
        steps = []

        def install_part(command, **kwargs):
            if '-c' in command:
                return completed
            part = 'pip' if 'pip' in command else 'npm' if 'ci' in command else 'build'
            steps.append(part)
            if part == fail:
                raise subprocess.CalledProcessError(1, command)
            if part == 'npm':
                (modules / '.package-lock.json').touch()
                next_cli.touch()
            if part == 'build':
                index.touch()
            return completed

        with patch.multiple(start, ENV=env, PYTHON=python, STAMP=stamp, INDEX=index), \
                patch('subprocess.run', side_effect=install_part):
            for fail, expected in [('build', ['npm', 'build']), ('pip', ['build', 'pip'])]:
                steps.clear()
                with self.assertRaises(subprocess.CalledProcessError):
                    start.install('npm', 'first')
                self.assertEqual(steps, expected)
                self.assertFalse(stamp.exists())
            fail = None
            for signature, missing, expected in [
                ('first', None, ['pip']),
                ('first', index, ['build', 'pip']),
                ('first', next_cli, ['npm', 'build', 'pip']),
                ('changed', None, ['npm', 'build', 'pip']),
            ]:
                steps.clear()
                if missing:
                    missing.unlink()
                start.install('npm', signature)
                self.assertEqual(steps, expected)
                self.assertEqual(stamp.read_text(), signature)
                self.assertFalse(pending.exists())
                pending.write_text('pip first')

    def test_explicit_repair_preserves_the_entire_environment_and_avoids_workspace(self):
        env = self.checkout / '.venv'
        env.mkdir()
        (env / 'keep').write_text('before')
        with patch.object(start, 'ENV', env), patch.object(sys, 'argv', ['start.py', '--repair']), \
                patch.object(start, 'prerequisites', return_value='npm'), \
                patch.object(start, 'build_signature', return_value='new'), patch.object(start, 'install') as install:
            start.main()
        install.assert_called_once_with('npm', 'new')
        self.assertFalse(env.exists())
        self.assertEqual([p.read_text() for p in self.checkout.glob('.venv-recovery-*/.venv/keep')], ['before'])
        self.assertFalse(self.career.exists())

    def test_release_refuses_unrelated_files_before_installation(self):
        self.career.mkdir()
        (self.career / 'note').write_text('unchanged')
        with patch('subprocess.run') as run, self.assertRaisesRegex(ValueError, 'new, empty'):
            run_release.launch(self.root, self.career, 8766)
        run.assert_not_called()
        self.assertEqual((self.career / 'note').read_text(), 'unchanged')
        self.assertFalse((self.root / 'EmploymentAgency').exists())

    def test_release_requires_hash_and_retries_failed_pip_before_creating_data(self):
        failure = subprocess.CalledProcessError(1, 'pip')
        with patch('subprocess.run', side_effect=[None, failure, None, failure]) as run:
            for _ in range(2):
                with self.assertRaises(subprocess.CalledProcessError):
                    run_release.launch(self.root, self.career, 8766)
                self.assertFalse(self.career.exists())
                self.assertIn('-I', run.call_args.args[0])
                self.assertRegex(run.call_args.args[0][-1], r'\.whl#sha256=[0-9a-f]{64}$')
        self.assertEqual(run.call_count, 4)

    def test_release_rechecks_the_destination_after_downloading(self):
        def install(command, **kwargs):
            if 'pip' in command:
                self.career.mkdir()
                (self.career / 'note').touch()
            self.assertNotIn('init', command)

        with patch('subprocess.run', side_effect=install), self.assertRaisesRegex(ValueError, 'new, empty'):
            run_release.launch(self.root, self.career, 8766)
        self.assertTrue((self.career / 'note').is_file())

    def test_release_will_not_replace_missing_or_different_data(self):
        root = self.root / 'EmploymentAgency' / f'launcher-{run_release.VERSION}'
        root.mkdir(parents=True)
        (root / 'launcher').write_text(run_release.VERSION)
        (root / 'workspace').write_text(str(self.career), encoding='utf-8')
        for workspace in (None, self.root / 'different'):
            with patch('subprocess.run') as run, self.assertRaisesRegex(ValueError, 'missing or different'):
                run_release.launch(self.root, workspace, 8766)
            run.assert_not_called()
        self.assertFalse(self.career.exists())
