#!/usr/bin/env python3
"""Shrink old backups and upgrade leftovers without losing a backup.

The installed release keeps its backup ZIP. Earlier backups and older workspace
exports become byte-exact zstd deltas against it, and `--rebuild` recreates any
of them. Files that can be rebuilt (dependencies, build caches, verified test
restores) are removed. Interpreters, wheels, source archives and verification
records always stay.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

BACKUP = 'pre-upgrade-workspace.zip'
CACHES = ('source/frontend/node_modules', 'source/frontend/.next',
          'source/frontend/.next-public-preview', 'source/build')
RECENT = 60 * 60


def file_digest(path):
    with open(path, 'rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def size(path):
    if not path.exists():
        return 0
    files = path.rglob('*') if path.is_dir() else (path,)
    return sum(file.lstat().st_size for file in files if not file.is_dir() or file.is_symlink())


def zstd(*arguments):
    program = shutil.which('zstd')
    if not program:
        raise ValueError('Install the zstd command first, for example with: brew install zstd')
    subprocess.run([program, '-q', '--long=31', *map(str, arguments)], check=True)


def beside(archive, suffix):
    return archive.with_name(archive.name + suffix)


def rebuild(archive, target):
    """Write the original bytes of a backup ZIP to target and verify them."""
    if archive.is_file():
        shutil.copyfile(archive, target)
        return
    record = json.loads(beside(archive, '.json').read_text())
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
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
    if not backup.is_file() or not recorded.is_file():
        return None
    actual = file_digest(backup)
    return actual if actual == recorded.read_text().split()[0] else None


def sealed_source(release):
    try:
        recorded = json.loads((release / 'package-verification.json').read_text())['source_archive_sha256']
        return file_digest(release / 'source.tar.gz') == recorded
    except (OSError, ValueError, KeyError):
        return False


def store_delta(archive, base, checksum, base_checksum):
    with tempfile.TemporaryDirectory(dir=archive.parent) as temp:
        delta, check = Path(temp) / 'delta.zst', Path(temp) / 'check.zip'
        zstd('-9', '-T0', f'--patch-from={base}', archive, '-o', delta)
        if size(delta) > size(archive) * 0.9:
            print(f'  keep {archive.name}: a delta would not save space')
            return
        zstd('-d', f'--patch-from={base}', delta, '-o', check)
        if file_digest(check) != checksum:
            raise ValueError(f'The delta for {archive} does not recreate it. The original was kept.')
        beside(archive, '.json').write_text(json.dumps({
            'base': os.path.relpath(base, archive.parent), 'base_sha256': base_checksum, 'sha256': checksum,
            'rebuild': f'python3 scripts/compact-recovery.py --rebuild "{archive}"',
        }, indent=2) + '\n')
        delta.replace(beside(archive, '.zst'))
    archive.unlink()


def compact(root, workspace, apply):
    pin = json.loads((workspace / 'workspace.lock.json').read_text())
    releases = sorted(path for path in root.iterdir()
                      if path.is_dir() and not path.is_symlink() and (path / 'wheel').is_dir())
    installed = next((path for path in releases if Path(pin['python']).is_relative_to(path)), None)
    if installed is None:
        raise ValueError('workspace.lock.json does not point to a release in this folder')
    base, base_checksum = installed / BACKUP, verified(installed)
    if base_checksum is None:
        raise ValueError(f'The installed release {installed.name} has no verified backup. Nothing was changed.')
    exports = workspace / '.runtime/exports'
    before = size(root) + size(exports)

    def store(archive, checksum):
        print(f'  store {archive.name} as a delta: {size(archive) / 1e6:.0f} MB')
        if apply:
            store_delta(archive, base, checksum, base_checksum)

    for release in releases:
        current = release == installed
        checksum = base_checksum if current else verified(release)
        remove = [release / name for name in CACHES]
        if not current and sealed_source(release):
            remove = [release / 'source']
        if checksum:
            remove.append(release / 'restored-workspace')
        print(f'{release.name}{" (installed)" if current else ""}')
        for path in remove:
            if path.is_dir() and not path.is_symlink():
                print(f'  remove {path.relative_to(release)}: {size(path) / 1e6:.0f} MB')
                if apply:
                    shutil.rmtree(path)
        if not current and (release / BACKUP).is_file():
            if checksum:
                store(release / BACKUP, checksum)
            else:
                print(f'  keep {BACKUP}: it does not match its recorded checksum')
    print('Workspace exports')
    for archive in sorted(exports.glob('*.zip')):
        if archive.is_symlink() or time.time() - archive.stat().st_mtime < RECENT:
            print(f'  keep {archive.name}: it may still be downloading')
        else:
            store(archive, file_digest(archive))
    if apply:
        print(f'{before / 1e6:.0f} MB -> {(size(root) + size(exports)) / 1e6:.0f} MB')
    else:
        print('Nothing was changed. Add --apply to continue.')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('root', type=Path, nargs='?', help='folder that holds one subfolder per release')
    parser.add_argument('--workspace', type=Path, help='career workspace with the workspace.lock.json pin')
    parser.add_argument('--apply', action='store_true', help='make the changes instead of listing them')
    parser.add_argument('--rebuild', type=Path, metavar='ZIP', help='recreate a backup ZIP from its delta')
    args = parser.parse_args()
    try:
        if args.rebuild:
            archive = args.rebuild.expanduser().resolve()
            if archive.exists():
                raise ValueError(f'{archive} already exists')
            with tempfile.TemporaryDirectory(dir=archive.parent) as temp:
                rebuild(archive, Path(temp) / 'rebuilt.zip')
                (Path(temp) / 'rebuilt.zip').replace(archive)
            print(archive)
        elif args.root and args.workspace:
            compact(args.root.expanduser().resolve(), args.workspace.expanduser().resolve(), args.apply)
        else:
            parser.error('give a recovery folder and --workspace, or use --rebuild')
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as exc:
        sys.exit(f'Stopped: {exc}')


if __name__ == '__main__':
    main()
