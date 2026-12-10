"""Exercise release cleanup with small fictional recovery folders."""
import hashlib
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/compact-recovery.py'


def sha(body):
    return hashlib.sha256(body).hexdigest()


@unittest.skipUnless(shutil.which('zstd'), 'zstd is not installed')
class CompactRecovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'recovery'
        self.workspace = Path(temp.name) / 'workspace'
        self.workspace.mkdir()
        shared = random.Random(7).randbytes(400_000)
        self.backups = {name: shared + name.encode() * 50 for name in ('first', 'second', 'third')}
        for name, body in self.backups.items():
            self.release(name, body)
        self.install('second')

    def release(self, name, body):
        release = self.root / name
        for path, content in {
            'wheel/app.whl': b'wheel', 'release-env/bin/python': b'python',
            'source/README.md': b'source', 'source/frontend/node_modules/package/index.js': b'dependency',
            'restored-workspace/state.json': b'{}', 'source.tar.gz': b'sealed source',
            'pre-upgrade-workspace.zip': body, 'backup-sha256.txt': sha(body).encode() + b'\n',
            'package-verification.json': json.dumps({'source_archive_sha256': sha(b'sealed source')}).encode(),
        }.items():
            (release / path).parent.mkdir(parents=True, exist_ok=True)
            (release / path).write_bytes(content)

    def install(self, name):
        (self.workspace / 'workspace.lock.json').write_text(
            json.dumps({'python': str(self.root.resolve() / name / 'release-env/bin/python')}))

    def run_script(self, *arguments):
        return subprocess.run([sys.executable, str(SCRIPT), *map(str, arguments)], capture_output=True, text=True)

    def compact(self, *arguments):
        return self.run_script(self.root, '--workspace', self.workspace, *arguments)

    def contents(self):
        return {path.relative_to(self.root).as_posix(): path.read_bytes()
                for path in self.root.rglob('*') if path.is_file()}

    def assert_rebuilds(self, name):
        result = self.run_script('--rebuild', self.root / name / 'pre-upgrade-workspace.zip')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / name / 'pre-upgrade-workspace.zip').read_bytes(), self.backups[name])

    def test_preview_changes_nothing(self):
        before = self.contents()
        result = self.compact()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('Nothing was changed', result.stdout)
        self.assertEqual(self.contents(), before)

    def test_earlier_backups_rebuild_exactly_after_compaction(self):
        result = self.compact('--apply')
        self.assertEqual(result.returncode, 0, result.stderr)
        installed, earlier = self.root / 'second', self.root / 'first'
        self.assertEqual((installed / 'pre-upgrade-workspace.zip').read_bytes(), self.backups['second'])
        self.assertTrue((installed / 'source/README.md').is_file())
        self.assertFalse((installed / 'source/frontend/node_modules').exists())
        self.assertFalse((earlier / 'source').exists())
        self.assertFalse((earlier / 'restored-workspace').exists())
        self.assertFalse((earlier / 'pre-upgrade-workspace.zip').exists())
        self.assertLess((earlier / 'pre-upgrade-workspace.zip.zst').stat().st_size, 10_000)
        for name in self.backups:
            for kept in ('wheel/app.whl', 'release-env/bin/python', 'source.tar.gz', 'package-verification.json'):
                self.assertTrue((self.root / name / kept).is_file())
        self.assert_rebuilds('first')
        self.assert_rebuilds('third')

    def test_backups_still_rebuild_after_a_later_upgrade(self):
        self.compact('--apply')
        self.backups['fourth'] = self.backups['second'] + b'later records'
        self.release('fourth', self.backups['fourth'])
        self.install('fourth')
        result = self.compact('--apply')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((self.root / 'second/pre-upgrade-workspace.zip').exists())
        self.assert_rebuilds('first')
        self.assert_rebuilds('second')

    def test_older_exports_shrink_and_rebuild_at_their_recorded_path(self):
        exports = self.workspace / '.runtime/exports'
        exports.mkdir(parents=True)
        body = self.backups['second'] + b'exported later'
        unrelated = random.Random(8).randbytes(50_000)
        for name, content in {'old': body, 'recent': body, 'unrelated': unrelated}.items():
            (exports / f'{name}.zip').write_bytes(content)
            if name != 'recent':
                os.utime(exports / f'{name}.zip', (1, 1))
        result = self.compact('--apply')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((exports / 'recent.zip').read_bytes(), body)
        self.assertEqual((exports / 'unrelated.zip').read_bytes(), unrelated)
        self.assertFalse((exports / 'old.zip').exists())
        result = self.run_script('--rebuild', exports / 'old.zip')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((exports / 'old.zip').read_bytes(), body)

    def test_unverified_files_are_kept(self):
        (self.root / 'first/pre-upgrade-workspace.zip').write_bytes(b'changed')
        (self.root / 'third/source.tar.gz').write_bytes(b'changed')
        result = self.compact('--apply')
        self.assertIn('does not match its recorded checksum', result.stdout)
        self.assertEqual((self.root / 'first/pre-upgrade-workspace.zip').read_bytes(), b'changed')
        self.assertTrue((self.root / 'first/restored-workspace').is_dir())
        self.assertTrue((self.root / 'third/source/README.md').is_file())

    def test_stops_without_a_verified_installed_release(self):
        (self.root / 'second/backup-sha256.txt').write_text('0' * 64)
        before = self.contents()
        self.assertIn('no verified backup', self.compact('--apply').stderr)
        self.assertEqual(self.contents(), before)
        self.install('elsewhere')
        self.assertIn('does not point to a release', self.compact('--apply').stderr)
        self.assertEqual(self.contents(), before)

    def test_changed_base_is_reported_instead_of_rebuilding_wrong_data(self):
        self.compact('--apply')
        (self.root / 'second/pre-upgrade-workspace.zip').write_bytes(b'changed')
        result = self.run_script('--rebuild', self.root / 'first/pre-upgrade-workspace.zip')
        self.assertIn('cannot be rebuilt', result.stderr)
        self.assertFalse((self.root / 'first/pre-upgrade-workspace.zip').exists())


if __name__ == '__main__':
    unittest.main()
