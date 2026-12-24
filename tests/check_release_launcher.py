"""Exercise the downloaded launcher on POSIX with no checkout, Git, Node or real data."""
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from urllib.request import ProxyHandler, build_opener


def run_once(home, first):
    downloads = home / 'Downloads'
    env = {**os.environ, 'HOME': str(home), 'EA_CONFIG_HOME': str(home / 'config'),
           'PATH': str(downloads), 'PIP_DISABLE_PIP_VERSION_CHECK': '1'}
    if not first:
        env['PIP_NO_INDEX'] = '1'
    log = home / ('install.log' if first else 'return.log')
    with log.open('wb') as output:
        app = subprocess.Popen([sys.executable, '-I', downloads / 'run_release.py', '--port', '0'],
                               cwd=downloads, env=env, stdout=output, stderr=subprocess.STDOUT,
                               start_new_session=True)
        try:
            deadline = time.monotonic() + 240
            while time.monotonic() < deadline:
                lines = log.read_text(errors='replace').splitlines()
                addresses = [line.split()[-1] for line in lines if line.startswith('Employment Agency: http://127.0.0.1:')]
                if addresses:
                    break
                if app.poll() is not None:
                    raise RuntimeError('Launcher exited before startup. Check Python, pip and release availability.')
                time.sleep(.2)
            else:
                raise TimeoutError('No loopback address printed in four minutes.')
            client = build_opener(ProxyHandler({}))
            for route in ('/', '/discover/', '/career/', '/search/', '/settings/', '/history/'):
                with client.open(addresses[0] + route, timeout=10) as response:
                    assert response.status == 200 and b'<!DOCTYPE html>' in response.read(60)
            with client.open(addresses[0] + '/api/state', timeout=10) as response:
                state = json.load(response)['state']
            assert Path(state['_workspace']['path']) == home / 'Documents/my-career-workspace'
            assert not state['applications']
            return state['_workspace']['workspace_id']
        finally:
            if app.poll() is None:
                os.killpg(app.pid, signal.SIGINT)
                try:
                    assert app.wait(timeout=10) == 0
                except subprocess.TimeoutExpired:
                    os.killpg(app.pid, signal.SIGKILL)
                    app.wait()
                    raise


if __name__ == '__main__':
    if os.name != 'posix':
        raise SystemExit('Ctrl+C proof needs macOS or Linux. Use test_start.py on Windows.')
    with tempfile.TemporaryDirectory(prefix='release launcher ') as directory:
        home = Path(directory).resolve()
        downloads = home / 'Downloads'
        downloads.mkdir()
        shutil.copyfile(Path(__file__).resolve().parents[1] / 'run_release.py', downloads / 'run_release.py')
        # A neighboring module must never shadow the isolated installed wheel.
        (downloads / 'employment_agency.py').write_text('raise RuntimeError("Wrong import")')
        first_id = run_once(home, first=True)
        assert first_id and run_once(home, first=False) == first_id
    print('Release launcher passed. Six routes, Ctrl+C, same workspace on restart, zero applications.')
