"""Use the public CLI to prepare and verify one fictional application. No account needed."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def first_draft(root):
    workspace = root / 'Fictional career'
    env = {**os.environ, 'EA_CONFIG_HOME': str(root / 'config'), 'PYTHONUTF8': '1'}

    def cli(*args, payload=None):
        return subprocess.check_output(
            [sys.executable, '-m', 'employment_agency', '--workspace', workspace, *args],
            input=json.dumps(payload).encode() if payload is not None else b'',
            cwd=HERE.parent, env=env, timeout=60,
        )

    def action(name, payload=None):
        return json.loads(cli('action', name, payload=payload))

    sample = json.loads((HERE / 'workflow.json').read_bytes())
    cli('init')
    lookup = action('company-avoid')
    if Path(lookup['workspace']) != workspace or lookup['companies']:
        raise ValueError('Expected the new, empty workspace. Stopping before adding data.')

    action('identity', sample['identity'])
    fact = action('fact', sample['fact'])
    # This sample supplies a pre-reviewed fictional fact. A real user must review their own.
    action('confirm', {'id': fact['id']})
    profile = action('profile', sample['profile'])
    job = action('job', sample['job'])
    draft = action('local-package', {'profile_id': profile['id'], 'job_id': job['id']})

    saved = json.loads(cli('state'))['applications']
    if (len(saved) != 1 or saved[0]['id'] != draft['id'] or saved[0]['status'] != 'draft'
            or saved[0]['fact_ids'] != [fact['id']]):
        raise ValueError('Expected one saved draft based on the confirmed fact.')
    documents = ['resume.pdf', 'cover-letter.pdf']
    for name in documents:
        path = workspace / draft['folder'] / draft['documents'][name]
        if not path.read_bytes().startswith(b'%PDF-'):
            raise ValueError(f'Expected a PDF for {name}.')
    return {'status': 'draft', 'fictional': True, 'verified': documents, 'submitted': 0}


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='agency-example-') as directory:
        result = first_draft(Path(directory).resolve())
    print(json.dumps(result))
