"""Keep every job search to a few fitting roles with some variety between them."""

from collections import Counter
import re

from . import companies
from .company_best_matches import MAX_REASON, comparison_context, potentially_suitable, vacancy_groups


LIMIT = 5
PER_ROLE_TYPE = 2
MAX_ROLE_TYPE = 80
FIELDS = {'job_id', 'role_type', 'reason'}

_QUALIFIER = re.compile(r'\s*[(\[|,;:–—].*|\s+-\s.*')
_LEVEL = re.compile(
    r'\b(?:senior|snr|sr|junior|jnr|jr|lead|principal|staff|associate|assistant|intern|graduate|entry level|'
    r'mid(?:dle)?(?: (?:level|senior))?|head of|i{1,3}|iv|[1-4])\b\.?'
)


def title_role_type(title):
    """Treat seniority, team and location variants of a title as the same kind of role."""
    label = ' '.join(title.casefold().split())
    core = _QUALIFIER.sub('', label).replace('-', ' ')
    return ' '.join(_LEVEL.sub(' ', core).split()) or label


def varied(rows):
    """Choose one of each role type, then fill spare places within the per-type limit."""
    chosen, repeats, same_employer = [], [], []
    employers = {}
    for row in rows:
        role_type = title_role_type(row['job']['title'])
        employer = companies.name_key(row['job']['employer'])
        if role_type not in employers:
            employers[role_type] = employer
            chosen.append(row)
            if len(chosen) == LIMIT:
                return chosen
        elif employer == employers[role_type]:
            same_employer.append((role_type, row))
        else:
            repeats.append((role_type, row))

    counts = Counter(employers.keys())
    for role_type, row in repeats + same_employer:
        if counts[role_type] < PER_ROLE_TYPE:
            counts[role_type] += 1
            chosen.append(row)
            if len(chosen) == LIMIT:
                break
    return chosen


def label(value, limit, message):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise ValueError(message)
    return ' '.join(value.split())


def review(state, profile, checked, picks):
    """Validate the roles an agent will present. The agent supplies fit and role type."""
    if not isinstance(picks, list) or len(picks) > LIMIT:
        raise ValueError(f'Shortlist at most {LIMIT} roles for the whole search, or none when no role fits')
    jobs = {job['id']: job for job in checked}
    links, unavailable, _ = comparison_context(state)
    selected, types = [], Counter()
    for pick in picks:
        if not isinstance(pick, dict) or set(pick) != FIELDS:
            raise ValueError('Each shortlisted role needs a job_id, role_type and reason')
        job = jobs.get(pick['job_id']) if isinstance(pick['job_id'], str) else None
        if not job:
            raise ValueError('Shortlist only checked job IDs from this research task')
        if (not potentially_suitable(job, profile, unavailable)
                or companies.discovery_status(state, job)['cooling']):
            raise ValueError(f"{job['title']} is unavailable or conflicts with the search profile")
        role_type = label(pick['role_type'], MAX_ROLE_TYPE,
                          f'Give each shortlisted role a role type of 1 to {MAX_ROLE_TYPE} characters')
        reason = label(pick['reason'], MAX_REASON,
                       f'Give each shortlisted role a fit reason of 1 to {MAX_REASON} characters')
        types[role_type.casefold()] += 1
        selected.append({**{key: job.get(key) for key in ('title', 'employer', 'location', 'url', 'salary')},
                         'job_id': job['id'], 'role_type': role_type, 'reason': reason})
    groups = vacancy_groups({row['job_id']: jobs[row['job_id']] for row in selected}, links)
    if len(set(groups.values())) != len(selected):
        raise ValueError('Shortlist distinct vacancies. Two entries refer to the same vacancy')
    if any(count > PER_ROLE_TYPE for count in types.values()):
        raise ValueError(f'Vary the shortlist: include at most {PER_ROLE_TYPE} roles of the same role type')
    return selected
