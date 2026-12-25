"""Verify the running local app without reading full state or printing private data."""
import argparse
import hashlib
from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import re


def get(port, route):
    # Direct loopback only. HTTPConnection does not use proxies or follow redirects.
    connection = HTTPConnection('127.0.0.1', port, timeout=5)
    try:
        connection.request('GET', '/api/' + route)
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError
        return json.loads(response.read(4 * 1024 * 1024))
    finally:
        connection.close()


def check(port, workspace):
    if get(port, 'runtime')['mode'] != 'local':
        raise ValueError
    lookup = get(port, 'company-avoid')['result']
    if lookup['workspace'] != str(workspace.resolve()) or not isinstance(lookup['companies'], list):
        raise ValueError
    guide = get(port, 'research-workflow')['result']
    version = guide['package_version']
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version) or not isinstance(guide['text'], str):
        raise ValueError
    if not guide['text'] or hashlib.sha256(guide['text'].encode()).hexdigest() != guide['sha256']:
        raise ValueError
    return {'status': 'ok', 'package_version': version, 'cooldowns': len(lookup['companies'])}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workspace', required=True, type=Path, help='Expected absolute career workspace path')
    parser.add_argument('--port', type=int, default=8766, help='Local app port (default 8766)')
    args = parser.parse_args()
    if not args.workspace.is_absolute() or not 1 <= args.port <= 65535:
        parser.error('Provide an absolute workspace path and a port from 1 to 65535.')
    try:
        result = check(args.port, args.workspace)
    except (HTTPException, OSError):
        parser.exit(2, 'Cannot connect. Check the local server and port.\n')
    except (KeyError, TypeError, ValueError, RuntimeError):
        parser.exit(2, 'Check failed. Verify the local build, port and active SQLite workspace before continuing.\n')
    print(json.dumps(result))
