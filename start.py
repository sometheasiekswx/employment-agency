"""Build and run Employment Agency from a source checkout. Requires only stdlib to start."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
ENV = ROOT / '.venv'
PYTHON = ENV / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
STAMP = ENV / 'agency-build'
INDEX = ROOT / 'employment_agency/web/index.html'


def log(message):
    print(message, file=sys.stderr, flush=True)


def prerequisites():
    node = shutil.which('node')
    npm = shutil.which('npm')
    if not node or not npm:
        raise ValueError('Install Node.js 24+ with npm from https://nodejs.org/ and reopen the terminal.')
    version = subprocess.check_output([node, '--version'], text=True).strip()
    if int(version.lstrip('v').split('.')[0]) < 24:
        raise ValueError(f'Found Node.js {version}. Install Node.js 24+ and reopen the terminal.')
    try:
        import ensurepip
        import venv
    except ImportError as exc:
        raise ValueError('Python needs venv and ensurepip. On Debian/Ubuntu install python3-venv.') from exc
    npm_version = subprocess.check_output([npm, '--version'], text=True).strip()
    log(f'Python {sys.version.split()[0]}, Node.js {version}, npm {npm_version} ready.')
    return npm


def build_signature():
    """Invalidate a completed install when dependencies or UI inputs change."""
    frontend = ROOT / 'frontend'
    inputs = [ROOT / 'pyproject.toml', frontend / 'package.json', frontend / 'package-lock.json',
              frontend / 'next.config.ts', frontend / 'tsconfig.json']
    for folder in ('src', 'scripts', 'public'):
        inputs.extend(p for p in (frontend / folder).rglob('*')
                      if p.is_file() and not p.is_relative_to(frontend / 'public/pdfjs'))
    signature = hashlib.sha256()
    for path in sorted(inputs):
        signature.update(path.relative_to(ROOT).as_posix().encode())
        signature.update(hashlib.sha256(path.read_bytes()).digest())
    return signature.hexdigest()


def check_environment():
    check = 'import sys; sys.exit(sys.version_info < (3, 11) or sys.prefix == sys.base_prefix)'
    if (ENV.is_symlink() or not (ENV / 'pyvenv.cfg').is_file() or not PYTHON.is_file()
            or subprocess.run([PYTHON, '-I', '-c', check]).returncode):
        raise ValueError('Invalid .venv. Stop the app and use start.py --repair to preserve it and rebuild here.')


def install(npm, signature):
    def step(label, *command):
        log(label)
        subprocess.run(command, cwd=ROOT, stdout=sys.stderr, check=True)

    if ENV.is_symlink():
        raise ValueError('Use a checkout with a local .venv directory, not a link.')
    pending = ENV / 'agency-installing'
    if pending.is_symlink() or STAMP.is_symlink():
        raise ValueError('Check the setup files in .venv. They must not be links.')
    if not ENV.exists():
        ENV.mkdir()
        pending.write_text('venv', encoding='ascii')
    checkpoint = pending.read_text(encoding='ascii') if pending.is_file() else ''
    if checkpoint == 'venv':
        step('1/4 Creating .venv', sys.executable, '-m', 'venv', ENV)
    check_environment()
    STAMP.unlink(missing_ok=True)
    # Only skip work that succeeded in this interrupted setup with the same inputs.
    modules = ROOT / 'frontend/node_modules'
    deps_ready = (checkpoint in (f'build {signature}', f'pip {signature}')
                  and (modules / '.package-lock.json').is_file()
                  and (modules / 'next/dist/bin/next').is_file())
    web_ready = deps_ready and checkpoint == f'pip {signature}' and INDEX.is_file()
    if not deps_ready:
        pending.write_text('npm', encoding='ascii')
        step('2/4 Installing pinned frontend packages', npm, '--prefix', 'frontend', 'ci', '--ignore-scripts')
    if not web_ready:
        pending.write_text(f'build {signature}', encoding='ascii')
        step('3/4 Building the browser app', npm, '--prefix', 'frontend', 'run', 'build')
        if not INDEX.is_file():
            raise ValueError('The build did not produce the local site. Check the frontend build and retry.')
    pending.write_text(f'pip {signature}', encoding='ascii')
    step('4/4 Installing Python packages', PYTHON, '-m', 'pip', 'install', '.')
    STAMP.write_text(signature, encoding='ascii')
    pending.unlink()
    log('Setup complete. The app uses .venv and the local frontend build.')


def preserve_environment():
    """Explicit repair only. Preserve every old file, even for an incomplete venv."""
    if ENV.is_symlink() or (ENV.exists() and not ENV.is_dir()):
        raise ValueError('Refusing to move a link or file. Check the .venv path.')
    if Path(sys.prefix).resolve() == ENV.resolve():
        raise ValueError('Deactivate the environment and run --repair with a system Python.')
    if ENV.exists():
        backup = Path(tempfile.mkdtemp(prefix='.venv-recovery-', dir=ROOT)) / '.venv'
        ENV.rename(backup)
        log(f'Previous environment preserved in {backup}')


def select_workspace(value):
    """Return the resolved folder and whether it needs initialization."""
    if not value.strip():
        raise ValueError('Supply a new folder or an existing career workspace.')
    target = Path(value).expanduser()
    if target.is_symlink() and not target.exists():
        raise ValueError('This link points to a missing folder. Check the workspace location.')
    path = target.resolve()
    if path.is_relative_to(ROOT):
        raise ValueError('Keep your career workspace outside this software checkout.')
    if (path / 'workspace.sqlite3').is_file():
        return path, False
    if path.exists():
        if (path / 'state.json').is_file():
            raise ValueError('Found state.json without a live database. See migration and restore-snapshot in docs/running-locally.md.')
        if not path.is_dir() or any(path.iterdir()):
            raise ValueError('Choose a new or empty folder, or a workspace containing workspace.sqlite3.')
    return path, True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--workspace', metavar='FOLDER', help='Create or reopen a private SQLite workspace and serve it')
    mode.add_argument('--check', action='store_true', help='Check source prerequisites without installing or opening data')
    mode.add_argument('--setup', action='store_true', help='Install or rebuild .venv and the frontend without opening data')
    mode.add_argument('--repair', action='store_true', help='Move .venv aside and rebuild without opening career data')
    mode.add_argument('--smoke', action='store_true', help='Make and verify one fictional draft in a temporary workspace')
    parser.add_argument('--port', type=int, help='Local port with --workspace (default 8766, 0 picks a free port)')
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        parser.error('Install Python 3.11+ from https://www.python.org/downloads/ and try again.')
    if args.port is not None and (not args.workspace or not 0 <= args.port <= 65535):
        parser.error('Use --port 0 to 65535 with --workspace.')
    try:
        if args.check:
            prerequisites()
            return
        path, create = select_workspace(args.workspace) if args.workspace is not None else (None, False)
        signature = build_signature()
        if args.repair or args.setup or not ENV.exists() or (ENV / 'agency-installing').is_file():
            npm = prerequisites()
            if args.repair:
                preserve_environment()
            elif (ENV / 'agency-installing').is_file():
                log('Resuming interrupted setup. Completed steps with unchanged inputs can be reused.')
            install(npm, signature)
            if path and select_workspace(args.workspace) != (path, create):
                raise ValueError('The workspace changed during setup. Check the folder and backups before continuing.')
        else:
            check_environment()
            if (not INDEX.is_file() or STAMP.is_symlink() or not STAMP.is_file()
                    or STAMP.read_text(encoding='ascii') != signature):
                raise ValueError('Source changed or setup is incomplete. Stop the app and run start.py --setup with Python 3.11+.')
        if args.setup or args.repair:
            return
        if args.smoke:
            command = [PYTHON, 'examples/first_draft.py']
        else:
            app = [PYTHON, '-m', 'employment_agency', '--workspace', path]
            if create:
                subprocess.run([*app, 'init'], cwd=ROOT, check=True)
            log('Open the printed address. On first use, check the folder and choose Use this workspace. Ctrl+C stops the app.')
            command = [*app, 'serve', '--port', str(8766 if args.port is None else args.port)]
        # Replace the launcher so interrupting a long-running server releases the workspace.
        if os.name != 'nt':
            os.chdir(ROOT)
            os.execv(str(PYTHON), command)
        return subprocess.call(command, cwd=ROOT)
    except subprocess.CalledProcessError as exc:
        parser.exit(2, f'Command failed ({exc.returncode}). Fix the error above and repeat the same command. '
                    'See docs/running-locally.md#troubleshooting.\n')
    except (ValueError, OSError, RuntimeError) as exc:
        parser.exit(2, f'Cannot start Employment Agency. {exc}\n')
    except KeyboardInterrupt:
        log('Interrupted. Repeat the same command when ready.')
        return 130


if __name__ == '__main__':
    sys.exit(main())
