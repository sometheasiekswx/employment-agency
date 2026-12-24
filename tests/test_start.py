"""Source launcher checks. Never install into or open the caller's real environment."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import start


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
        self.assertEqual(start.workspace_path(str(self.career)), self.career)
        self.assertFalse(self.career.exists())
        self.career.mkdir()
        self.assertEqual(start.workspace_path(str(self.career)), self.career)
        for path in (' ', str(self.checkout), str(self.checkout / 'personal')):
            with self.assertRaises(ValueError):
                start.workspace_path(path)
        if os.name != 'nt':
            alias = self.root / 'alias'
            alias.symlink_to(self.checkout, target_is_directory=True)
            with self.assertRaises(ValueError):
                start.workspace_path(str(alias / 'career'))
        (self.career / 'leave alone').touch()
        with self.assertRaisesRegex(ValueError, 'empty folder'):
            start.workspace_path(str(self.career))
        (self.career / 'state.json').touch()
        with self.assertRaisesRegex(ValueError, 'restore-snapshot'):
            start.workspace_path(str(self.career))
        (self.career / 'workspace.sqlite3').touch()
        self.assertEqual(start.workspace_path(str(self.career)), self.career)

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
