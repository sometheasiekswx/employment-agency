#!/usr/bin/env python3
"""Shrink old backups and upgrade leftovers without losing a backup.

The installed release keeps its backup ZIP. Every other backup, and each older
workspace export, becomes a byte-exact zstd delta against it, and `--rebuild`
recreates any of them. Installed dependencies and build caches are removed.
Everything else stays, including source folders and test restores, because they
can hold work that exists nowhere else.
"""
import argparse
from contextlib import contextmanager, nullcontext
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time

BACKUP = 'pre-upgrade-workspace.zip'
CACHES = ('source/frontend/node_modules', 'source/frontend/.next',
          'source/frontend/.next-public-preview', 'source/build')
RECENT = 60 * 60
TEMPORARY = '.compact-recovery-'
FAILURES = (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError)


def file_digest(path):
    with open(path, 'rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def size(path):
    if not path.exists():
        return 0
    files = path.rglob('*') if path.is_dir() else (path,)
    return sum(file.lstat().st_size for file in files if not file.is_dir() or file.is_symlink())


def zstd_program():
    program = shutil.which('zstd')
    if not program:
        raise ValueError('Install the zstd command first, for example with: brew install zstd')
    return program


def zstd(*arguments):
    subprocess.run([zstd_program(), '-q', '--long=31', *map(str, arguments)], check=True)


def beside(archive, suffix):
    return archive.with_name(archive.name + suffix)


def staging(folder):
    return tempfile.TemporaryDirectory(prefix=TEMPORARY, dir=folder)


def sync(path):
    """Wait until a file, or the list of files in a folder, has reached the disk."""
    if path.is_dir() and os.name == 'nt':
        return
    descriptor = os.open(path, os.O_RDONLY if path.is_dir() else os.O_RDWR)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


@contextmanager
def only_run(root):
    """Two runs could each store a backup against the one that the other removes."""
    with open(root / '.compact-recovery.lock', 'a+b') as handle:
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise ValueError('Another cleanup of this recovery folder is running')
        yield


def rebuild(archive, target):
    """Write the original bytes of a compacted ZIP to target and verify them."""
    if not beside(archive, '.json').is_file():
        raise ValueError(f'{archive} is missing and has no delta beside it')
    record = json.loads(beside(archive, '.json').read_text())
    with staging(target.parent) as temp:
        base = Path(os.path.normpath(archive.parent / record['base']))
        if not base.is_file():
            original, base = base, Path(temp) / 'base.zip'
            rebuild(original, base)
        if file_digest(base) != record['base_sha256']:
            raise ValueError(f'{record["base"]} changed, so {archive.name} cannot be rebuilt from it')
        zstd('-d', f'--patch-from={base}', beside(archive, '.zst'), '-o', target)
    if file_digest(target) != record['sha256']:
        raise ValueError(f'The rebuilt {archive.name} failed its checksum')


def verified(release):
    """Return the backup checksum only when it matches the one recorded at upgrade time."""
    backup, recorded = release / BACKUP, release / 'backup-sha256.txt'
    try:
        if backup.is_symlink():
            return None
        actual = file_digest(backup)
        return actual if recorded.read_text(errors='replace').split()[:1] == [actual] else None
    except OSError:
        return None


def check_delta(archive, checksum):
    """Refuse to replace a delta that holds anything but this exact ZIP."""
    delta, record = beside(archive, '.zst'), beside(archive, '.json')
    if record.is_file():
        if json.loads(record.read_text())['sha256'] != checksum:
            raise ValueError(f'{delta} holds a different backup. Keep the new ZIP in a folder of its own')
    elif delta.exists():
        raise ValueError(f'{delta} already exists and was not made by this script')


def store_delta(archive, base, checksum, base_checksum):
    """Replace a ZIP with a delta, but only after the delta has recreated the ZIP."""
    checksum = checksum or file_digest(archive)
    if archive.samefile(base):
        raise ValueError('it is the same file as the installed backup')
    check_delta(archive, checksum)
    with staging(archive.parent) as temp:
        new_delta, new_record, check = (Path(temp) / name for name in ('delta.zst', 'delta.json', 'check.zip'))
        zstd('-9', '-T0', f'--patch-from={base}', archive, '-o', new_delta)
        if size(new_delta) > size(archive) * 0.9:
            print(f'  keep {archive.name}: a delta would not save space')
            return
        zstd('-d', f'--patch-from={base}', new_delta, '-o', check)
        if file_digest(check) != checksum:
            raise ValueError('its delta does not recreate it')
        try:
            base_path = os.path.relpath(base, archive.parent)
        except ValueError:  # Windows has no relative path between drives.
            base_path = str(base)
        new_record.write_text(json.dumps({
            'base': base_path, 'base_sha256': base_checksum, 'sha256': checksum,
            'rebuild': f'python3 scripts/compact-recovery.py --rebuild "{archive}"',
        }, indent=2) + '\n')
        for path in (new_delta, new_record):
            sync(path)
        new_record.replace(beside(archive, '.json'))
        new_delta.replace(beside(archive, '.zst'))
    sync(archive.parent)
    archive.unlink()


def compact(root, workspace, apply):
    """Preview or apply the cleanup and return the paths that could not be processed."""
    pin = json.loads((workspace / 'workspace.lock.json').read_text())
    if not isinstance(pin, dict) or not isinstance(pin.get('python'), str):
        raise ValueError('workspace.lock.json does not record the installed interpreter as "python"')
    if apply:
        zstd_program()
    releases = sorted(path for path in root.iterdir()
                      if path.is_dir() and not path.is_symlink() and (path / 'wheel').is_dir())
    interpreter = Path(pin['python']).parent.resolve()
    installed = next((path for path in releases if interpreter.is_relative_to(path)), None)
    if installed is None:
        raise ValueError('workspace.lock.json does not point to a release in this folder')
    base, base_checksum = installed / BACKUP, verified(installed)
    if base_checksum is None:
        hint = f' Recreate it first with --rebuild "{base}".' if beside(base, '.zst').is_file() else ''
        raise ValueError(f'The installed release {installed.name} has no {BACKUP} that matches its '
                         f'backup-sha256.txt.{hint} Nothing was changed.')
    if beside(base, '.json').is_file():
        check_delta(base, base_checksum)
    exports = (workspace / '.runtime/exports').resolve()
    before = size(root) + size(exports)
    problems = []

    def attempt(path, change, *arguments):
        try:
            change(*arguments)
        except FAILURES as exc:
            problems.append(path)
            print(f'  keep {path.name}: {exc}')

    def store(archive, checksum=None):
        print(f'  store {archive.name} as a delta: {size(archive) / 1e6:.0f} MB now')
        if apply:
            attempt(archive, store_delta, archive, base, checksum, base_checksum)

    if apply:
        for folder in (*releases, exports):
            for leftover in folder.glob(TEMPORARY + '*'):
                shutil.rmtree(leftover, ignore_errors=True)
        # A rebuilt backup can still have its old delta. Other backups will now depend
        # on this ZIP, so do not leave a delta that makes the ZIP look safe to delete.
        if beside(base, '.json').is_file():
            beside(base, '.zst').unlink(missing_ok=True)
            beside(base, '.json').unlink()

    for release in releases:
        current = release == installed
        print(f'{release.name}{" (installed)" if current else ""}')
        for path in (release / name for name in CACHES):
            # A different resolved path means that a link leads out of this release.
            if path.is_dir() and path.resolve() == path:
                print(f'  remove {path.relative_to(release)}: {size(path) / 1e6:.0f} MB')
                if apply:
                    attempt(path, shutil.rmtree, path)
        restored = release / 'restored-workspace'
        if restored.is_dir():
            print(f'  keep restored-workspace: {size(restored) / 1e6:.0f} MB. Delete it yourself if it was only a test.')
        if not current and (release / BACKUP).exists():
            checksum = verified(release)
            if checksum:
                store(release / BACKUP, checksum)
            else:
                print(f'  keep {BACKUP}: it could not be verified against its recorded checksum')
    print('Workspace exports')
    for archive in sorted(exports.glob('*.zip')):
        if archive.is_symlink() or time.time() - archive.stat().st_mtime < RECENT:
            print(f'  keep {archive.name}: it may still be downloading')
        else:
            store(archive)
    if apply:
        print(f'{before / 1e6:.0f} MB -> {(size(root) + size(exports)) / 1e6:.0f} MB')
    else:
        print('Nothing was changed. Add --apply to continue.')
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('root', type=Path, nargs='?', help='folder that holds one subfolder per release')
    parser.add_argument('--workspace', type=Path, help='career workspace with the workspace.lock.json pin')
    parser.add_argument('--apply', action='store_true', help='make the changes instead of listing them')
    parser.add_argument('--rebuild', type=Path, metavar='ZIP', help='recreate a backup ZIP from its delta')
    args = parser.parse_args()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit('Stopped'))
    try:
        if args.rebuild:
            archive = args.rebuild.expanduser().resolve()
            if archive.exists():
                raise ValueError(f'{archive} already exists')
            with staging(archive.parent) as temp:
                rebuilt = Path(temp) / 'rebuilt.zip'
                rebuild(archive, rebuilt)
                sync(rebuilt)
                rebuilt.replace(archive)
            print(archive)
        elif args.root and args.workspace:
            root = args.root.expanduser().resolve()
            with only_run(root) if args.apply else nullcontext():
                problems = compact(root, args.workspace.expanduser().resolve(), args.apply)
            if problems:
                sys.exit(f'{len(problems)} could not be processed and stayed as they were:\n'
                         + '\n'.join(map(str, problems)))
        else:
            parser.error('give a recovery folder and --workspace, or use --rebuild')
    except FAILURES as exc:
        sys.exit(f'Stopped: {exc}')


if __name__ == '__main__':
    main()
