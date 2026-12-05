"""Optional local master layout. Never compile an imported advert or remote template."""
from pathlib import Path
import os
import re
import shutil
import subprocess
import tempfile
from . import documents, imports, matching
from .store import digest, encode, atomic, now, uid
from .workspaces import inside, settings, city_for

SKILLS_PLACEHOLDER = '[add relevant skills]'
# Wording that offers a choice or examples does not say which names are held.
_ALTERNATIVES = re.compile(
    r'\b(?:or|either|any|one of|at least|such as|e\.g|for example|for instance|including|includes?|similar'
    r'|equivalent|comparable|related|others?|another|etc)\b|(?<![\w-])like\b', re.I)
# Listing phrasing in front of a name: "Experience with Kubernetes".
_LISTING_PREFIX = re.compile(
    r'(?:hands[- ]on )?(?:experience|knowledge|understanding|proficiency|familiarity|expertise|skills?)'
    r' (?:working with|with|in|of|using) ', re.I)
_NAME = re.compile(r'(?=.*[^\W\d_])[\w+#./&-]+(?: [\w+#./&-]+){0,3}')
_FUNCTION_WORDS = frozenset(
    'a an the of in on at to for with within without across from by into through over under between about as per '
    'via using is are be been being was were has have having do does can could will would should must may might '
    'that which who this these those it its their our your you we they them us my i not no all both each every '
    'more most than some many multiple various several when where while how what why if then also and or but'.split())
_REQUIREMENT_WORDS = frozenset(
    'experience experienced experiences skill skills knowledge understanding ability abilities able familiarity '
    'familiar proficiency proficient expertise strong solid good excellent proven demonstrated minimum years year '
    'required preferred desirable essential'.split())
# A single letter after one of these is a grade or a stage, not a language: "Level C", "Series C".
_GRADE_WORDS = frozenset(
    'level grade band tier class category type plan option part phase stage step series section vitamin'.split())
_SECTION_BREAK = re.compile(r'\\section\*?\{|\\end\{document\}')
# An unused placeholder takes its list separator with it: the one before it ("Docker, and"),
# or else the one after it.
_UNUSED_PLACEHOLDER = re.compile(
    r',\s*(?:(?:and|\\&)\s+)?{p}|\s+(?:and|\\&)\s+{p}|{p}(?:[ \t]*,[ \t]*|[ \t]+(?:and|\\&)[ \t]+)?'.replace(
        '{p}', re.escape(SKILLS_PLACEHOLDER)))

def plain(s):
    s = re.sub(r'\\href\{(?:\\.|[^\\{}])*\}\{((?:\\.|[^\\{}])*)\}', r'\1', s)
    s = re.sub(r'\\(?:textbf|textit|mbox)\{((?:\\.|[^\\{}])*)\}', r'\1', s)
    s = s.replace(r'\textbar\ ', '| ').replace(r'\textbar', '|').replace(r'\hfill', '   ')
    s = re.sub(r'\\([$%&#_])', r'\1', s)
    return s.replace('--', '–').strip()


def normalized(s):
    return re.sub(r'\W', '', plain(s)).casefold()


def header_fields(tex):
    """Read identity from the supported master header; fail on layout drift."""
    header = tex.split(r'\begin{document}', 1)[1].split(r'\section{Profile}', 1)[0]
    patterns = {
        'name': r'\\color\{navy\}\s+([^{}]+)\}\\par',
        'headline': r'\{\\large (.*?)\}\\par',
        'location': r'\\mbox\{([^{}]+)\}',
        'email': r'\\href\{mailto:[^{}]+\}\{([^{}]+)\}',
        'phone': r'\\href\{tel:[^{}]+\}\{([^{}]+)\}',
    }
    result = {}
    for key, pattern in patterns.items():
        match = re.search(pattern, header)
        if not match:
            raise ValueError('Cannot read master header field: ' + key)
        result[key] = plain(match.group(1))
    return result


def word_copy(tex, dest):
    """Editable companion with matching content and master-inspired Word styles.
    LaTeX/PDF remain the authoritative layout; Word pagination may differ.
    """
    from docx import Document
    from docx.shared import Pt, Mm, RGBColor
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    d = Document(); sec=d.sections[0]
    sec.page_height=Mm(297);sec.page_width=Mm(210)
    sec.top_margin=sec.bottom_margin=sec.left_margin=sec.right_margin=Mm(17)
    d.styles['Normal'].font.name='Latin Modern Roman'; d.styles['Normal'].font.size=Pt(11)
    d.styles['Normal'].paragraph_format.space_after=Pt(2)
    fields = None
    if r'\section{Profile}' in tex:
        try:
            fields = header_fields(tex)
        except (IndexError, ValueError):
            pass
    if fields is None:
        # Read semantic blocks from the document body and remove formatting.
        body = tex.split(r'\begin{document}', 1)[1].split(r'\end{document}', 1)[0]
        literal_braces = {r'\{': '{', r'\}': '}', r'\\': r'\\'}
        for line in body.splitlines():
            line = re.sub(r'\\(?:begin|end)\{[A-Za-z*]+\}', '', line).strip()
            if not line:
                continue
            heading = re.fullmatch(r'\\(subsection|section)\*?\{(.+)\}', line)
            if heading:
                d.add_heading(plain(heading[2]), level=1 if heading[1] == 'section' else 2)
                continue
            line = re.sub(r'\\fontsize\s*\{[^{}]*\}\s*\{[^{}]*\}', '', line)
            line = re.sub(r'\\(?:color|vspace)\*?\{[^{}]*\}', '', line)
            line = re.sub(r'\\(?:LARGE|Large|large|small|bfseries|selectfont|raggedright)\b', '', line)
            bullet = line.startswith(r'\item ')
            line = plain(line.removeprefix(r'\item ').replace(r'\par', '').removesuffix(r'\\'))
            # Formatting groups may span physical lines. Bare braces group TeX;
            # escaped braces are literal document text and must survive.
            line = re.sub(r'\\\\|\\[{}]|[{}]', lambda m: literal_braces.get(m[0], ''), line).strip()
            if line:
                d.add_paragraph(line, 'List Bullet' if bullet else None)
        d.save(dest)
        return
    body=tex.split(r'\section{Profile}',1)[1]
    d.add_heading(fields['name'], 0)
    for line in [fields['headline'], fields['location'], fields['email']+' | '+fields['phone']]:
        d.add_paragraph(line)
    body=r'\section{Profile}'+body
    for line in body.splitlines():
        line=line.strip()
        if not line or line.startswith((r'\begin',r'\end')):continue
        m=re.match(r'\\section\{(.*?)\}',line)
        if m:
            p=d.add_heading(m.group(1),1);p.paragraph_format.keep_with_next=True
            for run in p.runs:run.font.color.rgb=RGBColor.from_string('17384D');run.font.size=Pt(13)
            borders=OxmlElement('w:pBdr');bottom=OxmlElement('w:bottom');bottom.set(qn('w:val'),'single');bottom.set(qn('w:sz'),'4');bottom.set(qn('w:color'),'17384D');borders.append(bottom);p._p.get_or_add_pPr().append(borders)
            continue
        m=re.match(r'\\role\{(.*?)\}\{(.*?)\}\{(.*?)\}\{(.*?)\}',line)
        if m:
            role,dates,employer,location=m.groups();p=d.add_paragraph();p.add_run(plain(role)+' | '+plain(dates)).bold=True;p.paragraph_format.keep_with_next=True
            p=d.add_paragraph(employer+' | '+location);p.paragraph_format.keep_with_next=True;continue
        bullet=line.startswith(r'\item ')
        line=line.removeprefix(r'\item ').replace(r'\par','').removesuffix('\\\\')
        d.add_paragraph(plain(line), 'List Bullet' if bullet else None)
    d.save(dest)



def compile_tex(tex, limit=2):
    from pypdf import PdfReader
    compiler = shutil.which('pdflatex')
    if not compiler and Path('/Library/TeX/texbin/pdflatex').is_file():
        compiler = '/Library/TeX/texbin/pdflatex'
    if not compiler:
        raise ValueError('Install a LaTeX compiler to use the master layout')
    # TeX's restricted input/output policy also applies to local templates.
    env = dict(os.environ, openin_any='p', openout_any='p')
    with tempfile.TemporaryDirectory(prefix='career-document-') as temp:
        path = Path(temp)
        (path / 'document.tex').write_text(tex, encoding='utf-8')
        for _ in range(2):
            result = subprocess.run([compiler, '-no-shell-escape', '-interaction=nonstopmode',
                                     '-halt-on-error', 'document.tex'], cwd=path, env=env,
                                    capture_output=True, timeout=60)
            if result.returncode:
                raise ValueError('LaTeX compilation failed; review your local source')
        log = (path / 'document.log').read_text(errors='replace')
        if 'Overfull \\hbox' in log or 'Overfull \\vbox' in log:
            raise ValueError('Document layout overflow; review before using')
        pdf = (path / 'document.pdf').read_bytes()
        reader = PdfReader(path / 'document.pdf')
        if not 1 <= len(reader.pages) <= limit:
            raise ValueError('Document exceeds configured page limit')
        text = '\n'.join(pg.extract_text() or '' for pg in reader.pages)
        return pdf, text


def _is_skill_name(item):
    if not _NAME.fullmatch(item):
        return False
    words = item.split()
    # An all-caps token (IT, SOLID) is an acronym, not the ordinary word.
    ordinary = ['' if len(w) > 1 and w.isupper() else w.casefold() for w in words]
    if any(w in _REQUIREMENT_WORDS for w in ordinary):
        return False
    # Slash-joined names are a choice unless every part is short: CI/CD, TCP/IP, C/C++.
    if any(not part or len(part) > 3 for w in words if '/' in w for part in w.split('/')):
        return False
    function = [w in _FUNCTION_WORDS for w in ordinary]
    if not any(function):
        return True
    # "Ruby on Rails", "Infrastructure as Code": only inside a capitalised name.
    return not (function[0] or function[-1]) and all(
        f or w[0].isupper() or w[0].isdigit() for f, w in zip(function, words))


def skill_names(text):
    """Names a skill fact states outright; none for prose or a choice of alternatives."""
    text = ' '.join(text.split()).rstrip('.!?')
    if _ALTERNATIVES.search(text):
        return []
    label, colon, rest = text.partition(':')
    if colon:
        # "Technical: Python, SQL" carries a label; a longer lead-in is a sentence.
        if len(label.split()) > 3:
            return []
        text = rest.strip()
    prefix = _LISTING_PREFIX.match(text)
    if prefix:
        text = text[prefix.end():]
    names = [n for n in re.split(r'\s*[,;]\s*(?:(?:and|&)\s+)?|\s+(?:and|&)\s+', text, flags=re.I) if n]
    # One piece of prose makes the whole fact a sentence, so none of its pieces count.
    return names if names and all(map(_is_skill_name, names)) else []


def _starts_sentence(text, index):
    before = text[:index].rstrip(' \t-*•·–—')
    return not before or before[-1] in '.!?\n'


def _after_grade_word(text, index):
    word = re.search(r'(\w+)[ \t]+$', text[max(0, index - 40):index])
    return bool(word) and word[1].casefold() in _GRADE_WORDS


def _mentions(text, name, prose=True):
    """Whole-term search: "Go" is not in "good", "Java" not in "JavaScript", "C" not in "C++".

    In prose, a short name or an acronym is not read out of the ordinary word: "go" or
    "solid", "Go above and beyond" or "Solid understanding" at the start of a sentence, or
    the letter in "Level C". A skills line is a list, so there any whole term counts.
    """
    short = len(name) <= 2
    # A short name is not read out of a compound either: "C-level", "Go-to-market".
    joiner = '[.&-]' if short else '[.&]'
    words = r'\s+'.join(map(re.escape, name.split()))
    pattern = r'(?<!\w)(?<!\w%s)%s(?![\w+#])(?!%s\w)' % (joiner, words, joiner)
    for found in re.finditer(pattern, text, re.I):
        term = ' '.join(found[0].split())
        if prose and (short or name.isupper()) and (
                term.islower()
                or (not term.isupper() and _starts_sentence(text, found.start()))
                or (len(name) == 1 and _after_grade_word(text, found.start()))):
            continue
        return True
    return False


def _skill_key(name):
    return re.sub(r'[^\w+#]', '', name).casefold()


def _listed(text):
    """Comparison keys for the names a skills line already shows."""
    return {_skill_key(part) for part in re.split(r'[:,;|•·()]|\s(?:and|&)\s', text, flags=re.I)} - {''}


def _shown(tex):
    """Plain text of each master section that holds the placeholder, heading to next heading."""
    begin = max(tex.find(r'\begin{document}'), 0)
    bounds = [begin, *(m.start() for m in _SECTION_BREAK.finditer(tex, begin)), len(tex)]
    parts = [part for part in (tex[a:b] for a, b in zip(bounds, bounds[1:])) if SKILLS_PLACEHOLDER in part]
    # The placeholder's own line as well, in case it sits outside the document body.
    parts += [line for line in tex.splitlines() if SKILLS_PLACEHOLDER in line]
    parts = [re.sub(r'(?<!\\)%.*', '', part).replace(SKILLS_PLACEHOLDER, ' ') for part in parts]
    return [re.sub(r'\\\\|\\[A-Za-z]+\*?|[{}]', ' ', plain(part)) for part in parts]


def relevant_skills(tex, job, facts):
    """Skill names for the master's placeholder: confirmed, named by the vacancy, not yet listed.

    A wrongly listed skill misstates the candidate; a missing one can be added in the
    editor. So a fact adds names only when it is a plain list of names, and wording
    taken from a vacancy counts only when the whole of it is one name.
    """
    requirements = [r for r in job.get('requirements') or [] if isinstance(r, str)]
    vacancy = ' ; '.join([job.get('description') or '', *requirements])
    requirement_keys = {matching.skill_key(r) for r in requirements}
    usable = [(f, f['source'] if isinstance(f.get('source'), dict) else {}) for f in facts
              if f.get('category') in ('skill', 'skills') and f.get('confirmed')
              and not f.get('retired') and not f.get('conflict')]
    # Already on the resume: the placeholder's section of the master and the skills lines
    # imported from it. A name counts as shown by its key or as a whole term, whatever
    # separates it from its neighbours (a comma, \textbullet or $\cdot$).
    shown = _shown(tex) + [fact['text'] for fact, source in usable if source.get('master')]
    listed = {key for text in shown for line in text.splitlines() for key in _listed(line)}
    shown = '\n'.join(shown)
    skills = []
    for fact, source in usable:
        if source.get('master'):
            continue
        names = skill_names(fact['text'])
        # A requirement saved by "I have this skill", or repeated word for word, is the
        # vacancy's sentence: the vacancy cannot vouch for its separate parts.
        from_vacancy = (source.get('name') == matching.USER_CONFIRMED_SKILL_SOURCE
                        or matching.skill_key(fact['text']) in requirement_keys)
        if from_vacancy and len(names) > 1:
            continue
        for name in names:
            key = _skill_key(name)
            if key and key not in listed and not _mentions(shown, name, prose=False) and _mentions(vacancy, name):
                listed.add(key)
                skills.append(name)
    return skills


def fill_skills(tex, skills):
    """The names go in the first placeholder; any other placeholder is removed, as is the
    first when there is nothing to add."""
    head, found, rest = tex.partition(SKILLS_PLACEHOLDER)
    if skills and found:
        return head + documents.tex_escape(', '.join(skills)) + _UNUSED_PLACEHOLDER.sub('', rest)
    return _UNUSED_PLACEHOLDER.sub('', tex)


def render(root, directory, job, facts, available_facts=None):
    config = settings(root)
    master = inside(root, config['master'])
    if master.suffix != '.tex':
        raise ValueError('The optional master layout requires a .tex source; use the standard templates for other imports')
    tex = master.read_text()
    city = city_for(job, config)
    tex = tex.replace('[insert city name]', documents.tex_escape(city))
    priorities = {normalized(f['text']): i for i, f in enumerate(facts)}
    def order(match):
        items = re.findall(r'\\item\s+(.*?)(?=\\item|\Z)', match.group(1), re.S)
        items.sort(key=lambda t: priorities.get(normalized(t), 1000))
        return '\\begin{itemize}\n' + ''.join('\\item '+t.strip()+'\n' for t in items) + '\\end{itemize}'
    tex = re.sub(r'\\begin\{itemize\}(.*?)\\end\{itemize\}', order, tex, flags=re.S)
    # Skills come from confirmed workspace facts, never a global personal list.
    tex = fill_skills(tex, relevant_skills(tex, job, available_facts or facts))
    pdf, text = compile_tex(tex, config['resume_pages'])
    p = Path(directory)
    (p / 'resume.pdf').write_bytes(pdf)
    (p / 'resume.tex').write_text(tex)
    (p / 'resume.txt').write_text(text)
    word_copy(tex, p / 'resume.docx')
    from .packages import rewrite_email
    files = {name: (p / name).read_bytes() for name in documents.FILES}
    rewrite_email(files)
    (p / 'application.eml').write_bytes(files['application.eml'])
    import json
    evidence = json.loads((p / 'evidence.json').read_text())
    evidence['master_template'] = {'source': config['master'], 'sha256': digest(master.read_bytes()),
                                   'layout': 'Local LaTeX master; Word is an editable companion'}
    (p / 'evidence.json').write_bytes(encode(evidence))
    (p / 'checksums.json').write_bytes(encode({n: digest((p / n).read_bytes()) for n in documents.FILES}))


def candidates(path, data):
    """Keep associations explicit for supported role macros; unknown stays blank."""
    if Path(path).suffix.lower() != '.tex':
        return [{'text': line.strip(), 'association': '', 'dates': ''}
                for line in imports.extract(path, data).splitlines() if line.strip()]
    tex = data.decode()
    body = tex.split(r'\begin{document}', 1)[-1]
    # Ignore the decorative header; its contact fields are proposed separately.
    if r'\section{Profile}' in body:
        body = r'\section{Profile}' + body.split(r'\section{Profile}', 1)[1]
    results, association, dates, section = [], '', '', ''
    for line in body.splitlines():
        line = line.strip()
        heading = re.match(r'\\section\*?\{(.*?)\}', line)
        if heading:
            section = heading.group(1).casefold()
            association, dates = '', ''
            continue
        role = re.match(r'\\role\{(.*?)\}\{(.*?)\}\{(.*?)\}\{(.*?)\}', line)
        category = 'skills' if 'skill' in section else 'education' if 'education' in section else 'summary' if section == 'profile' else 'experience'
        if role:
            title, dates, association, location = role.groups()
            results.append({'text': plain(title), 'association': plain(association), 'dates': plain(dates), 'category': category})
            continue
        if not line or line.startswith((r'\begin', r'\end', r'\vspace', '%')):
            continue
        line = line.replace(SKILLS_PLACEHOLDER, '').strip()
        try:
            cleaned = imports.extract('line.tex', line.encode()).strip().strip(', ')
        except ValueError:
            continue
        if cleaned:
            results.append({'text': cleaned, 'association': plain(association), 'dates': plain(dates), 'category': category})
    return results or [{'text': line, 'association': '', 'dates': ''} for line in imports.extract(path, data).splitlines() if line.strip()]


def status(workspace, *, baseline=None):
    config = settings(workspace.path)
    path = inside(workspace.path, config['master'])
    if baseline is None:
        with workspace.lock:
            state = workspace.database.fields() if workspace.database else workspace.read()
            if state.get('workspace_id') != workspace.workspace_id:
                raise ValueError('Workspace identity changed on disk. Reopen the workspace.')
            baseline = state.get('master', {})
    if not path.is_file():
        return {'path': config['master'], 'exists': False, 'changed': bool(baseline.get('sha256'))}
    data = path.read_bytes()
    if len(data) > 10 * 1024 * 1024:
        raise ValueError('Master exceeds 10 MB')
    sha = digest(data)
    return {'path': config['master'], 'exists': True, 'sha256': sha,
            'changed': sha != baseline.get('sha256') or config['master'] != baseline.get('path'), 'accepted_sha256': baseline.get('sha256')}


def propose(workspace):
    info = status(workspace)
    if not info['exists']:
        raise ValueError('Add your master resume to ' + info['path'])
    data = inside(workspace.path, info['path']).read_bytes()
    if digest(data) != info['sha256']:
        raise ValueError('Master changed again; refresh and review the new changes')
    proposals = candidates(info['path'], data)
    if len(proposals) > 500:
        raise ValueError('Master has more than 500 candidate facts; split it before reconciliation')
    baseline = workspace.read().get('master', {})
    import difflib
    previous = b''
    if baseline.get('sha256'):
        old = inside(workspace.path, '.recovery/masters/' + baseline['sha256'])
        if old.exists():
            previous = old.read_bytes()
    before = imports.extract(baseline.get('path') or info['path'], previous).splitlines() if previous else []
    after = imports.extract(info['path'], data).splitlines()
    identity = {}
    if Path(info['path']).suffix == '.tex':
        try:
            identity = {k: v for k, v in header_fields(data.decode()).items() if k in ('name', 'email', 'phone', 'location')}
        except (ValueError, IndexError):
            pass
    if identity.get('location') and '[insert city name]' in identity['location']:
        identity['location'] = identity['location'].split('|', 1)[0].strip()
    current_state = workspace.read()
    fact_conflicts = []
    prior_master_paths = {info['path'], baseline.get('path') or info['path']}
    for index, candidate in enumerate(proposals):
        for existing in current_state['facts']:
            if (existing.get('confirmed') and not existing.get('retired') and
                existing.get('source', {}).get('master') not in prior_master_paths and
                candidate.get('association') and candidate.get('dates') and existing.get('dates') and
                normalized(candidate['association']) == normalized(existing.get('association', '')) and
                normalized(candidate['text']) == normalized(existing['text']) and
                normalized(candidate['dates']) != normalized(existing['dates'])):
                fact_conflicts.append({'candidate_index': index, 'fact_id': existing['id'], 'statement': existing['text'],
                                       'existing_dates': existing['dates'], 'proposed_dates': candidate['dates']})
    current_identity = current_state['identity']
    identity = {k: v for k, v in identity.items() if
                (normalized(v) != normalized(current_identity.get(k, '')) if k in ('name', 'phone')
                 else v != current_identity.get(k, ''))}
    return {**info, 'candidates': proposals, 'identity': identity, 'conflicts': fact_conflicts,
            'diff': '\n'.join(difflib.unified_diff(before, after, fromfile='Accepted master', tofile='Current master', lineterm=''))}


def accept(workspace, sha, selected_candidates=()):
    with workspace.lock:
        proposal = propose(workspace)
        if sha != proposal['sha256']:
            raise ValueError('Master changed again; refresh and review the new changes')
        candidates = proposal['candidates']
        # Omission accepts all candidates for existing callers. An explicit
        # empty list accepts the source and contact updates without any facts.
        if selected_candidates == ():
            selected = set(range(len(candidates)))
        else:
            if not isinstance(selected_candidates, list) or any(
                type(index) is not int or not 0 <= index < len(candidates)
                for index in selected_candidates
            ):
                raise ValueError('Select master candidate indexes from the displayed review')
            selected = set(selected_candidates)
            if len(selected) != len(selected_candidates):
                raise ValueError('Master candidate indexes must be unique')
        if any(conflict['candidate_index'] in selected for conflict in proposal['conflicts']):
            raise ValueError('Exclude the conflicting candidates or resolve the conflicting supplementary fact dates before accepting master updates')
        raw = inside(workspace.path, proposal['path']).read_bytes()
        if digest(raw) != sha:
            raise ValueError('Master changed again; refresh and review the new changes')
        atomic(inside(workspace.path, '.recovery/masters/' + sha), raw)
        with workspace.edit() as state:
            prior_master_paths = {proposal['path'], state.get('master', {}).get('path') or proposal['path']}
            for fact in state['facts']:
                if fact.get('source', {}).get('master') in prior_master_paths:
                    fact['retired'], fact['confirmed'] = True, False
            for index, item in enumerate(candidates):
                if index not in selected:
                    continue
                state['facts'].append({**item, 'id': uid(), 'category': item.get('category', 'experience'), 'claim_key': '',
                    'confirmed': True, 'conflict': False, 'retired': False, 'updated_at': now(),
                    'source': {'name': proposal['path'], 'master': proposal['path'], 'sha256': sha}})
            state['identity'].update(proposal.get('identity', {}))
            state['master'] = {'path': proposal['path'], 'sha256': sha, 'accepted_at': now()}
            state['events'].append({'type': 'master_reconciled', 'at': now(), 'sha256': sha})
        return {'confirmed': len(selected)}
