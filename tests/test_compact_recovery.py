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

    def run_script(self, *arguments, **environment):
        return subprocess.run([sys.executable, str(SCRIPT), *map(str, arguments)], capture_output=True, text=True,
                              env={**os.environ, **environment})

    def compact(self, *arguments, **environment):
        return self.run_script(self.root, '--workspace', self.workspace, *arguments, **environment)

    def compacted(self):
        result = self.compact('--apply')
        self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def export(self, name, body, *, recent=False):
        path = self.workspace / '.runtime/exports' / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        if not recent:
            os.utime(path, (1, 1))
        return path

    def contents(self):
        return {path.relative_to(self.root.parent).as_posix(): path.read_bytes()
                for path in self.root.parent.rglob('*') if path.is_file()}

    def assert_rebuilds(self, name):
        result = self.run_script('--rebuild', self.root / name / 'pre-upgrade-workspace.zip')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / name / 'pre-upgrade-workspace.zip').read_bytes(), self.backups[name])

    def test_preview_changes_nothing(self):
        self.export('old.zip', self.backups['second'] + b'exported later')
        before = self.contents()
        result = self.compact()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('Nothing was changed', result.stdout)
        self.assertEqual(self.contents(), before)

    def test_only_rebuildable_files_are_removed(self):
        for path in ('source/workspace/state.json', 'source/.git/HEAD', 'source/.env', 'restored-workspace/new.json'):
            (self.root / 'first' / path).parent.mkdir(exist_ok=True)
            (self.root / 'first' / path).write_bytes(b'exists nowhere else')
        before = self.contents()
        result = self.compacted()
        self.assertIn('keep restored-workspace', result.stdout)
        after = self.contents()
        backups = {f'recovery/{name}/pre-upgrade-workspace.zip' for name in ('first', 'third')}
        dependencies = {f'recovery/{name}/source/frontend/node_modules/package/index.js' for name in self.backups}
        self.assertEqual(before.keys() - after.keys(), backups | dependencies)
        deltas = {path + end for path in backups for end in ('.zst', '.json')}
        self.assertEqual(after.keys() - before.keys(), deltas | {'recovery/.compact-recovery.lock'})
        self.assertEqual({name: after[name] for name in before.keys() & after.keys()},
                         {name: before[name] for name in before.keys() & after.keys()})
        self.assertLess((self.root / 'first/pre-upgrade-workspace.zip.zst').stat().st_size, 10_000)
        self.assert_rebuilds('first')
        self.assert_rebuilds('third')

    def test_linked_folders_outside_the_release_are_left_alone(self):
        checkout = self.root.parent / 'checkout'
        shutil.move(self.root / 'first/source', checkout)
        try:
            (self.root / 'first/source').symlink_to(checkout, target_is_directory=True)
        except OSError:
            self.skipTest('This account cannot create links')
        self.compacted()
        self.assertTrue((checkout / 'frontend/node_modules/package/index.js').is_file())

    def test_backups_still_rebuild_after_a_later_upgrade(self):
        self.compacted()
        self.backups['fourth'] = self.backups['second'] + b'later records'
        self.release('fourth', self.backups['fourth'])
        self.install('fourth')
        self.compacted()
        self.assertFalse((self.root / 'second/pre-upgrade-workspace.zip').exists())
        self.assert_rebuilds('first')
        self.assert_rebuilds('second')

    def test_returning_to_an_earlier_release_keeps_every_backup(self):
        self.compacted()
        self.install('first')
        result = self.compact('--apply')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('--rebuild', result.stderr)
        self.assert_rebuilds('first')
        self.compacted()
        # Other backups now need this ZIP, so no leftover delta may suggest deleting it.
        self.assertFalse((self.root / 'first/pre-upgrade-workspace.zip.zst').exists())
        self.assertEqual((self.root / 'first/pre-upgrade-workspace.zip').read_bytes(), self.backups['first'])
        self.assert_rebuilds('second')
        self.assert_rebuilds('third')

    def test_a_new_backup_never_replaces_the_delta_of_another(self):
        self.compacted()
        first = self.root / 'first/pre-upgrade-workspace.zip'
        newer = self.backups['second'] + b'saved after returning to the first release'
        first.write_bytes(newer)
        (self.root / 'first/backup-sha256.txt').write_text(sha(newer))
        for installed in ('second', 'first'):
            with self.subTest(installed=installed):
                self.install(installed)
                before = self.contents()
                result = self.compact('--apply')
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('holds a different backup', result.stdout + result.stderr)
                self.assertEqual(self.contents(), before)
        first.unlink()
        self.assert_rebuilds('first')
        self.assert_rebuilds('third')

    def test_only_one_cleanup_runs_at_a_time(self):
        self.root.joinpath('.compact-recovery.lock').touch()
        holder = subprocess.Popen([sys.executable, '-c', '''if True:
            import runpy, sys
            from pathlib import Path
            with runpy.run_path(sys.argv[1])['only_run'](Path(sys.argv[2])):
                print('ready', flush=True)
                sys.stdin.read()
            ''', str(SCRIPT), str(self.root)], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        try:
            self.assertEqual(holder.stdout.readline().strip(), b'ready')
            self.assertIn('Another cleanup', self.compact('--apply').stderr)
            self.assertTrue((self.root / 'first/pre-upgrade-workspace.zip').is_file())
        finally:
            holder.communicate()
        self.compacted()

    def test_linked_backups_and_exports_are_left_alone(self):
        backup = self.root / 'first/pre-upgrade-workspace.zip'
        outside = self.root.parent / 'outside.zip'
        shutil.move(backup, outside)
        export = self.export('linked.zip', b'')
        export.unlink()
        try:
            for link in (backup, export):
                link.symlink_to(outside)
        except OSError:
            self.skipTest('This account cannot create links')
        os.utime(outside, (1, 1))
        self.compacted()
        self.assertTrue(backup.is_symlink() and export.is_symlink())
        self.assertEqual(outside.read_bytes(), self.backups['first'])

    def test_older_exports_shrink_and_rebuild_at_their_recorded_path(self):
        body = self.backups['second'] + b'exported later'
        unrelated = random.Random(8).randbytes(50_000)
        old, kept = self.export('old.zip', body), self.export('unrelated.zip', unrelated)
        recent = self.export('recent.zip', body, recent=True)
        self.compacted()
        self.assertEqual(recent.read_bytes(), body)
        self.assertEqual(kept.read_bytes(), unrelated)
        self.assertFalse(old.exists())
        result = self.run_script('--rebuild', old)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(old.read_bytes(), body)

    def test_unverified_backups_are_kept_and_the_rest_is_processed(self):
        (self.root / 'first/pre-upgrade-workspace.zip').write_bytes(b'changed')
        (self.root / 'first/backup-sha256.txt').write_text('')
        result = self.compacted()
        self.assertIn('could not be verified', result.stdout)
        self.assertEqual((self.root / 'first/pre-upgrade-workspace.zip').read_bytes(), b'changed')
        self.assertFalse((self.root / 'third/pre-upgrade-workspace.zip').exists())

    def test_a_backup_that_cannot_be_stored_is_reported_and_kept(self):
        first = self.root / 'first/pre-upgrade-workspace.zip'
        first.unlink()
        os.link(self.root / 'second/pre-upgrade-workspace.zip', first)
        (self.root / 'first/backup-sha256.txt').write_text(sha(self.backups['second']))
        own = self.export('own.zip', self.backups['second'] + b'exported later')
        own.with_name('own.zip.zst').write_bytes(b'made by someone else')
        result = self.compact('--apply')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('2 could not be processed', result.stderr)
        self.assertIn('same file as the installed backup', result.stdout)
        self.assertEqual(first.read_bytes(), self.backups['second'])
        self.assertTrue(own.is_file())
        self.assertEqual(own.with_name('own.zip.zst').read_bytes(), b'made by someone else')
        self.assert_rebuilds('third')

    @unittest.skipIf(os.name == 'nt', 'The stand-in command is a shell script')
    def test_originals_stay_when_a_delta_does_not_recreate_them(self):
        tools = self.root.parent / 'tools'
        tools.mkdir()
        # Report success, but add a byte to everything that is unpacked.
        (tools / 'zstd').write_text(f'''#!/bin/sh
"{shutil.which('zstd')}" "$@" || exit $?
case " $* " in *" -d "*) for target; do :; done; printf X >> "$target";; esac
''')
        (tools / 'zstd').chmod(0o755)
        self.export('old.zip', self.backups['second'] + b'exported later')
        before = {name: body for name, body in self.contents().items() if name.endswith('.zip')}
        result = self.compact('--apply', PATH=f'{tools}{os.pathsep}{os.environ["PATH"]}')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('does not recreate it', result.stdout)
        after = self.contents()
        self.assertEqual({name: body for name, body in after.items() if name.endswith('.zip')}, before)
        self.assertFalse([name for name in after if name.endswith('.zst')])

    def test_missing_zstd_stops_before_anything_changes(self):
        before = self.contents()
        result = self.compact('--apply', PATH='')
        self.assertIn('Install the zstd command', result.stderr)
        self.assertEqual(self.contents(), before | {'recovery/.compact-recovery.lock': b''})

    def test_stops_without_a_verified_installed_release(self):
        (self.root / 'second/backup-sha256.txt').write_text('0' * 64)
        before = self.contents()
        lock = {'recovery/.compact-recovery.lock': b''}
        self.assertIn('backup-sha256.txt', self.compact('--apply').stderr)
        self.assertEqual(self.contents(), before | lock)
        self.install('elsewhere')
        before = self.contents()
        self.assertIn('does not point to a release', self.compact('--apply').stderr)
        self.assertEqual(self.contents(), before)
        for pin in ('{}', '[]', '{"python": null}'):
            (self.workspace / 'workspace.lock.json').write_text(pin)
            self.assertIn('does not record the installed interpreter', self.compact('--apply').stderr)

    def test_leftovers_of_an_interrupted_run_are_cleared(self):
        leftover = self.root / 'first/.compact-recovery-stopped'
        leftover.mkdir()
        (leftover / 'check.zip').write_bytes(b'partial')
        self.compacted()
        self.assertFalse(leftover.exists())

    def test_rebuild_refuses_wrong_data_and_existing_files(self):
        self.compacted()
        backup = self.root / 'first/pre-upgrade-workspace.zip'
        record = backup.with_name(backup.name + '.json')
        valid = record.read_text()
        record.write_text(json.dumps({**json.loads(valid), 'sha256': '0' * 64}))
        self.assertIn('failed its checksum', self.run_script('--rebuild', backup).stderr)
        self.assertFalse(backup.exists())
        record.write_text(valid)
        backup.write_bytes(b'already here')
        self.assertIn('already exists', self.run_script('--rebuild', backup).stderr)
        self.assertEqual(backup.read_bytes(), b'already here')
        backup.unlink()
        (self.root / 'second/pre-upgrade-workspace.zip').write_bytes(b'changed')
        self.assertIn('cannot be rebuilt', self.run_script('--rebuild', backup).stderr)
        (self.root / 'second/pre-upgrade-workspace.zip').unlink()
        self.assertIn('is missing', self.run_script('--rebuild', backup).stderr)
        self.assertFalse(backup.exists())


if __name__ == '__main__':
    unittest.main()
