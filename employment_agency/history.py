"""Scoped history metadata and integrity-checked access to canonical versions."""
import json
from .packages import iter_versions
from .store import digest
from .workspaces import inside, settings


def versions(root, *, role=None, employer=None):
    result = []
    for key, (relative, data) in iter_versions(root, role=role, employer=employer):
        parts = relative.split('/')[1:]
        if len(parts) < 4:
            continue
        result.append({
            'id': key, 'city': parts[0], 'company': parts[1], 'job': parts[2],
            'label': '/'.join(parts[3:]), 'generated_at': data.get('generated_at', ''),
            'date_uncertain': bool(data.get('date_uncertain')),
            'source': data.get('source', 'Unknown source'), 'files': sorted(data['files']),
        })
    priority = settings(root)['preferred_locations']
    return sorted(result, key=lambda item: (
        priority.index(item['city']) if item['city'] in priority else len(priority),
        item['city'], item['company'], item['job'], item['label'],
    ))


def verified_file(root, key, name):
    # The recovery index already names every verifiable folder. Open just the
    # requested manifest and hash exactly the bytes we then parse.
    index_path = inside(root, '.recovery/index.json')
    if not index_path.is_file():
        raise ValueError('No verified recovery data for this version. Restore its original files.')
    index = json.loads(index_path.read_text())
    relative = next((folder for folder in index if folder.startswith('applications/')
                     and digest(folder.encode())[:24] == key), None)
    if relative is None:
        raise ValueError('Historical document not found or missing verified recovery data')
    raw = inside(root, relative + '/version.json').read_bytes()
    if digest(raw) != index[relative]:
        raise ValueError('Version manifest changed; recovery review is required')
    record = json.loads(raw)
    if name not in record['files']:
        raise ValueError('Historical document not found')
    path = inside(root, relative + '/' + name)
    if digest(path.read_bytes()) != record['files'][name]:
        raise ValueError('Document changed; validate edits in Applications first')
    return path
