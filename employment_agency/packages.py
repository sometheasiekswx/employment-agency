"""Canonical application versions, immutable recovery objects and named documents."""
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from email import policy
from email.parser import BytesParser
import io
import json
import os
import re
import subprocess
import tempfile
import shutil
from . import cover_letters
from .store import atomic, encode, digest, now
from .workspaces import inside, city_for, settings, time_zone


def segment(value):
    value = str(value).strip()
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '-', value).strip(' .') or 'Unknown'
    if clean.split('.')[0].upper() in {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10))}:
        clean = '_' + clean
    return clean if len(clean) <= 100 else clean[:80] + '-' + digest(value.encode())[:10]


def compact(value):
    return ''.join(c for c in str(value) if c.isalnum()) or 'Document'


def filename(original, name, city):
    stem, dot, ext = original.rpartition('.')
    label = {'resume': 'CV', 'cover-letter': 'CoverLetter', 'application': 'Application'}.get(stem)
    if original == 'application.pdf':
        label = 'CV-and-CoverLetter'
    return f'{compact(name)}-{label}-{compact(city)}.{ext}' if label else original


def record(root, app):
    return json.loads(inside(root, app['folder'] + '/version.json').read_text(encoding='utf-8'))


def letter_needs_revision(root, app):
    mapping = app.get('documents', {})
    if not app.get('folder') or 'evidence.json' not in mapping or 'cover-letter.pdf' not in mapping:
        return True
    try:
        manifest = record(root, app)
        evidence = json.loads(inside(root, app['folder'] + '/' + mapping['evidence.json']).read_bytes())
        return cover_letters.needs_revision(evidence, manifest['files'][mapping['cover-letter.pdf']])
    except (OSError, ValueError, KeyError):
        return True


def check_submission_version(root, app, job, facts):
    if changed(root, app):
        raise ValueError('Documents changed. Validate a new draft before applying')
    manifest = record(root, app)
    prepared_job = manifest['job']
    if any(prepared_job.get(key) != job.get(key) for key in (
        'id', 'title', 'employer', 'location', 'description', 'requirements', 'url'
    )):
        raise ValueError('The résumé belongs to a different listing. Prepare a new draft.')
    evidence_path = path_for(root, app, 'evidence.json')
    evidence = json.loads(evidence_path.read_text(encoding='utf-8'))
    current = {fact['id']: fact for fact in facts}
    for fact in evidence.get('facts', []):
        live = current.get(fact['id'], {})
        if (not live.get('confirmed') or live.get('retired') or live.get('conflict')
                or any(live.get(key) != fact.get(key) for key in ('text', 'association', 'dates'))):
            raise ValueError('Career evidence changed; prepare and review a new tailored version')
    config = settings(root)
    if config['require_tailored_cover_letter']:
        letter_name = app['documents'].get('cover-letter.pdf')
        if cover_letters.needs_revision(evidence, manifest['files'].get(letter_name)):
            raise ValueError(cover_letters.REVISION_NEEDED)
    if config['combine_application_pdfs'] and 'application.pdf' not in app['documents']:
        raise ValueError('Prepare a new version with the résumé-first application PDF before applying.')


def changed(root, app):
    try:
        folder = inside(root, app['folder'])
        baseline = json.loads(inside(root, '.recovery/versions/' + app['manifest_hash'] + '.json').read_text())
        result = []
        for name, sha in baseline['files'].items():
            path = inside(folder, name)
            if not path.is_file() or digest(path.read_bytes()) != sha:
                result.append(name)
        if digest(inside(folder, 'version.json').read_bytes()) != app['manifest_hash']:
            result.append('version.json')
        return result
    except (OSError, ValueError, KeyError):
        return ['Missing or invalid application version']


def seal(root, folder, expected_hash=None):
    """Preserve originals before they can be edited outside the app."""
    folder = inside(root, Path(folder).relative_to(root).as_posix())
    raw = inside(folder, 'version.json').read_bytes()
    key = digest(raw)
    if expected_hash is not None and key != expected_hash:
        raise ValueError('Version manifest differs from its recorded checksum')
    data = json.loads(raw)
    originals = {}
    for name, sha in data['files'].items():
        if not isinstance(sha, str) or not re.fullmatch('[a-f0-9]{64}', sha):
            raise ValueError('Invalid document checksum')
        body = inside(folder, name).read_bytes()
        if digest(body) != sha:
            raise ValueError('Cannot preserve an altered version: ' + name)
        originals[sha] = body
    for sha, body in originals.items():
        dest = inside(root, '.recovery/objects/' + sha)
        if dest.exists():
            if digest(dest.read_bytes()) != sha:
                raise ValueError('Recovery object checksum mismatch')
        else:
            atomic(dest, body)
    atomic(inside(root, '.recovery/versions/' + key + '.json'), raw)
    index_path = inside(root, '.recovery/index.json')
    index = json.loads(index_path.read_text()) if index_path.exists() else {}
    index[folder.relative_to(root).as_posix()] = key
    atomic(index_path, encode(index))
    return key


def iter_versions(root, *, role=None, employer=None):
    root = Path(root).resolve()
    base = inside(root, 'applications')
    for directory, children, names in os.walk(base):
        if employer or role:
            # Prune at the city and employer levels. Compare actual directory
            # names so untrusted filters are never used to build paths.
            depth = len(Path(directory).relative_to(base).parts)
            if depth == 1 and employer:
                children[:] = [name for name in children if name == employer]
            if depth == 2 and role:
                children[:] = [name for name in children if name == role]
        if 'version.json' not in names:
            continue
        folder = Path(directory).relative_to(root)
        if employer and (len(folder.parts) < 3 or folder.parts[2] != employer):
            continue
        if role and (len(folder.parts) < 4 or folder.parts[3] != role):
            continue
        try:
            rel = folder.as_posix()
            data = json.loads(inside(root, rel + '/version.json').read_bytes())
            if isinstance(data, dict) and isinstance(data.get('files'), dict):
                yield digest(rel.encode())[:24], (rel, data)
        except (ValueError, OSError):
            continue


def catalogue(root):
    return dict(iter_versions(root))


def restore_recovery(root, applications):
    """Rebuild recovery metadata for intact versions with an independent manifest."""
    index_path = inside(root, '.recovery/index.json')
    has_index = index_path.is_file()
    if has_index:
        try:
            index = json.loads(index_path.read_text())
        except (OSError, ValueError):
            return
        if not isinstance(index, dict):
            return
    else:
        index = {}
    recorded = {}
    for app in applications:
        folder = app.get('folder')
        if folder:
            recorded.setdefault(folder, set()).add(app.get('manifest_hash'))
    if has_index and recorded.keys() <= index.keys():
        return

    # Git is optional. A history-only version can use its committed manifest
    # when a clone has no recovery index. Never authenticate a working copy
    # solely from checksums stored in that same working copy.
    git = shutil.which('git') if not has_index else None
    environment = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
    environment['GIT_NO_LAZY_FETCH'] = '1'
    for folder, _ in catalogue(root).values():
        if folder in index:
            continue
        hashes = recorded.get(folder)
        if hashes is not None:
            if len(hashes) != 1 or None in hashes:
                continue
            expected = next(iter(hashes))
        elif git:
            try:
                committed = subprocess.run(
                    [git, '-C', str(root), 'cat-file', 'blob', f'HEAD:./{folder}/version.json'],
                    env=environment, capture_output=True, timeout=5,
                )
            except (OSError, subprocess.TimeoutExpired):
                continue
            if committed.returncode:
                continue
            expected = digest(committed.stdout)
        else:
            continue
        try:
            seal(root, inside(root, folder), expected)
        except (OSError, ValueError, KeyError, TypeError):
            # Changed or incomplete versions remain unverified and their files
            # remain in place for recovery from a known-good copy.
            continue


def rewrite_email(files, mapping=None):
    if 'application.eml' not in files:
        return
    msg = BytesParser(policy=policy.SMTP).parsebytes(files['application.eml'])
    attachments = list(msg.iter_attachments())
    combined_draft = (len(attachments) == 1 and
                      (attachments[0].get_filename() == 'application.pdf' or
                       '-CV-and-CoverLetter-' in (attachments[0].get_filename() or '')))
    if (len(attachments) != 2 and not combined_draft) or any(p.get_content_type() != 'application/pdf' for p in attachments):
        raise ValueError('Email draft must contain the application PDF or both document attachments')
    msg.set_payload([part for part in msg.iter_parts() if part not in attachments])
    roles = ('application.pdf',) if 'application.pdf' in files else ('resume.pdf', 'cover-letter.pdf')
    for role in roles:
        msg.add_attachment(files[role], maintype='application', subtype='pdf', filename=(mapping or {}).get(role, role))
    files['application.eml'] = msg.as_bytes()


def validate(files, config):
    from pypdf import PdfReader, PdfWriter
    from docx import Document
    packet = PdfWriter() if config.get('combine_application_pdfs') else None
    for role, limit in [('resume', config['resume_pages']), ('cover-letter', config['cover_letter_pages'])]:
        pdf = files.get(role + '.pdf')
        if not pdf:
            raise ValueError('Both CV and cover letter PDFs are required')
        reader = PdfReader(io.BytesIO(pdf), strict=True)
        if not 1 <= len(reader.pages) <= limit or not any(p.extract_text() for p in reader.pages):
            raise ValueError('PDF has no extractable text or exceeds page limit: ' + role)
        if packet is not None:
            for page in reader.pages:
                packet.add_page(page)
        if role + '.docx' in files:
            Document(io.BytesIO(files[role + '.docx']))
    if packet is not None:
        output = io.BytesIO()
        packet.write(output)
        files['application.pdf'] = output.getvalue()
    else:
        files.pop('application.pdf', None)
    rewrite_email(files)


def publish(root, files, job, identity, *, generated_at=None, source='Generated application', uncertain=False):
    config = settings(root)
    city = city_for(job, config)
    generated_at = generated_at or now()
    stamp = datetime.fromisoformat(generated_at)
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=time_zone(config['timezone']))
    stamp = stamp.astimezone(time_zone(config['timezone']))
    base = 'applications/' + '/'.join(segment(v) for v in (city, job['employer'], job['title']))
    day = base + '/' + stamp.strftime('%d-%m-%Y')
    path = day if not inside(root, day).exists() else day + '/' + stamp.strftime('%H-%M-%S')
    mapping = {name: filename(name, identity.get('name', 'Applicant'), city) for name in files if name != 'checksums.json'}
    if len(set(mapping.values())) != len(mapping):
        raise ValueError('Document naming collision')
    files = dict(files)
    rewrite_email(files, mapping)
    mapped = {mapping[k]: v for k, v in files.items() if k in mapping}
    if inside(root, path).exists():
        path += '-' + digest(encode({n: digest(b) for n, b in mapped.items()}))[:10]
    dest = inside(root, path)
    if dest.exists():
        raise ValueError('Generation timestamp collision; try again')
    data = {'schema': 2, 'source': source, 'generated_at': generated_at, 'date_uncertain': uncertain,
            'timezone': config['timezone'], 'job': job, 'documents': mapping,
            'files': {n: digest(b) for n, b in mapped.items()}, 'notice': 'Preserved version; presence does not imply submission.'}
    parent = inside(root, base)
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.pending-', dir=parent) as temp:
        staging = Path(temp) / 'version'
        staging.mkdir()
        for name, body in mapped.items():
            inside(staging, name).write_bytes(body)
        (staging / 'version.json').write_bytes(encode(data))
        dest.parent.mkdir(parents=True, exist_ok=True)
        staging.rename(dest)
    manifest_hash = seal(root, dest)
    return {'folder': path, 'documents': mapping, 'manifest_hash': manifest_hash}


def path_for(root, app, role):
    if changed(root, app):
        raise ValueError('Documents changed on disk; validate the edits before opening this version')
    mapping = app.get('documents', {})
    name = mapping.get(role)
    if not name:
        raise ValueError('Document is not available in this version')
    return inside(root, app['folder'] + '/' + name)


def adopt_edits(root, app, job, identity):
    """Validate edits first, publish a new version, then restore verified originals."""
    if not changed(root, app):
        raise ValueError('No external changes found')
    baseline_raw = inside(root, '.recovery/versions/' + app['manifest_hash'] + '.json').read_bytes()
    if digest(baseline_raw) != app['manifest_hash']:
        raise ValueError('Recovery manifest damaged')
    baseline = json.loads(baseline_raw)
    mapping = app['documents']
    folder = inside(root, app['folder'])
    files = {role: inside(folder, name).read_bytes() for role, name in mapping.items() if inside(folder, name).is_file()}
    config = settings(root)
    external_changes = {role for role, name in mapping.items() if digest(files.get(role, b'')) != baseline['files'].get(name)}
    for role in ('resume', 'cover-letter'):
        for ext in ('tex', 'docx'):
            name = mapping.get(role + '.' + ext)
            if name and role + '.' + ext in external_changes:
                if ext == 'docx':
                    pdf_name = mapping.get(role + '.pdf')
                    if not pdf_name or digest(files.get(role + '.pdf', b'')) == baseline['files'].get(pdf_name):
                        raise ValueError('Word source changed. Export its matching PDF into the same folder, then validate again. Automatic Word-to-PDF conversion is unavailable.')
                    files.pop(role + '.tex', None)
                    continue
                from .master import compile_tex
                pdf, plain = compile_tex(files[role + '.tex'].decode(), config[role.replace('-', '_') + '_pages'])
                files[role + '.pdf'], files[role + '.txt'] = pdf, plain.encode()
                if role == 'resume':
                    from .master import word_copy
                    with tempfile.TemporaryDirectory() as tmp:
                        target = Path(tmp) / 'resume.docx'
                        word_copy(files[role + '.tex'].decode(), target)
                        files[role + '.docx'] = target.read_bytes()
                else:
                    files.pop(role + '.docx', None)
    from pypdf import PdfReader
    for role in ('resume', 'cover-letter'):
        pdf_name = mapping.get(role + '.pdf')
        if pdf_name and digest(files[role + '.pdf']) != baseline['files'].get(pdf_name):
            files[role + '.txt'] = '\n'.join(p.extract_text() or '' for p in PdfReader(io.BytesIO(files[role + '.pdf'])).pages).encode()
            for ext in ('tex', 'docx'):
                name = mapping.get(role + '.' + ext)
                if name and role + '.' + ext in files and digest(files[role + '.' + ext]) == baseline['files'].get(name):
                    files.pop(role + '.' + ext)
    # Verify recovery BEFORE writing any result or restoring anything.
    originals = {}
    for name, sha in baseline['files'].items():
        body = inside(root, '.recovery/objects/' + sha).read_bytes()
        if digest(body) != sha:
            raise ValueError('Recovery object damaged')
        originals[name] = body
    if 'cover-letter.pdf' in files and digest(files['cover-letter.pdf']) != baseline['files'].get(mapping.get('cover-letter.pdf')):
        evidence = json.loads(originals[mapping['evidence.json']]) if 'evidence.json' in mapping else {}
        cover_letters.record_edit(evidence, files, originals[mapping['cover-letter.pdf']],
                                  originals.get(mapping.get('cover-letter.docx')))
        files['evidence.json'] = encode(evidence)
    validate(files, config)
    result = publish(root, files, job, identity, source='User-edited draft derived from ' + app['folder'])
    for name, body in originals.items():
        atomic(inside(folder, name), body)
    atomic(inside(folder, 'version.json'), baseline_raw)
    return result


def document_map(record):
    if record.get('documents'):
        return record['documents']
    result = {}
    for original, sha in record.get('source_files', {}).items():
        matches = [name for name, value in record['files'].items() if value == sha]
        if len(matches) == 1:
            result[original] = matches[0]
        elif original == 'application.eml':
            names = [name for name in record['files'] if name.endswith('.eml')]
            if len(names) == 1: result[original] = names[0]
    for name in record['files']:
        if name not in result.values(): result[name] = name
    return result
