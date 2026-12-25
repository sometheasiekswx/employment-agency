"""Download once and run with Python 3.11+ to install or reopen Employment Agency."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

VERSION = '0.10.1'
SHA256 = '03c8ba76faf3b4b208ace5b147e823cda78dfa6e197a83187507e606bd4a481d'
WHEEL = (f'https://github.com/sometheasiekswx/employment-agency/releases/download/v{VERSION}/'
         f'employment_agency_local-{VERSION}-py3-none-any.whl#sha256={SHA256}')


def workspace_path(requested, root, previous):
    target = requested.expanduser()
    if target.is_symlink():
        raise ValueError('Choose a direct workspace path instead of a link.')
    target = target.resolve()
    if previous:
        if previous != target or not (target / 'workspace.sqlite3').is_file():
            raise ValueError('The original workspace is missing or different. Check the path and backups before continuing.')
    elif (target.is_relative_to(root.resolve()) or root.resolve().is_relative_to(target)
          or target.exists() and (not target.is_dir() or any(target.iterdir()))):
        raise ValueError('Choose a new, empty folder outside the installation with --workspace PATH. '
                         'For existing career data, follow the backup and upgrade guide.')
    return target


def launch(home, workspace, port):
    # Never use a checkout, the caller's site-packages or a remembered workspace.
    root = home / 'EmploymentAgency' / f'launcher-{VERSION}'
    env = root / '.venv'
    python = env / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    owner, installed, selected = root / 'launcher', root / 'installed', root / 'workspace'
    if any(p.is_symlink() for p in (root, env, owner, installed, selected)):
        raise ValueError('The installation folder or a control file is a link. Check its location.')
    if root.exists() and any(root.iterdir()) and (
            not owner.is_file() or owner.read_text(encoding='ascii') != VERSION):
        raise ValueError(f'Existing installation files in {root}. Leave them in place and use the manual guide.')

    previous = Path(selected.read_text(encoding='utf-8')) if selected.is_file() else None
    requested = workspace or previous or home / 'Documents' / 'my-career-workspace'
    target = workspace_path(requested, root, previous)

    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not owner.exists():
        owner.write_text(VERSION, encoding='ascii')
    if (not installed.is_file() or installed.read_text(encoding='ascii') != SHA256
            or not (env / 'pyvenv.cfg').is_file() or not python.is_file()):
        print(f'Installing Employment Agency v{VERSION} in {root}. Pip checks the release SHA-256.', flush=True)
        subprocess.run([sys.executable, '-I', '-m', 'venv', env], cwd=root, check=True)
        subprocess.run([python, '-I', '-m', 'pip', 'install', '--disable-pip-version-check', WHEEL],
                       cwd=root, check=True)
        installed.write_text(SHA256, encoding='ascii')
        if workspace_path(requested, root, previous) != target:
            raise ValueError('The workspace path changed during setup. Check the folder before continuing.')

    app = [python, '-I', '-m', 'employment_agency', '--workspace', target]
    if not previous:
        subprocess.run([*app, 'init'], cwd=root, check=True)
        selected.write_text(str(target), encoding='utf-8')
    print(f'Workspace: {target}\nOpen the printed address. Ctrl+C stops the app. '
          'Run this file again to reopen it.', flush=True)
    command = [*app, 'serve', '--port', str(port)]
    if os.name != 'nt':
        os.chdir(root)
        os.execv(python, command)
    return subprocess.call(command, cwd=root)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workspace', type=Path, help='Choose a new career folder on the first run')
    parser.add_argument('--port', type=int, default=8766, help='Local port, or 0 for an available port')
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        parser.error('Install Python 3.11+ with venv and pip, then run this file again.')
    if not 0 <= args.port <= 65535:
        parser.error('Use a port from 0 to 65535.')
    try:
        return launch(Path.home(), args.workspace, args.port)
    except (OSError, ValueError, RuntimeError) as exc:
        parser.exit(2, f'Unable to start. {exc}\n')
    except subprocess.CalledProcessError:
        parser.exit(2, 'See the first error above. Check Python venv, pip and network access, then retry.\n')
    except KeyboardInterrupt:
        return 130


if __name__ == '__main__':
    sys.exit(main())
