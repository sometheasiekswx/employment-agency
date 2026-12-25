"""Transparent lexical evidence, not an ATS score or eligibility determination."""

import re
from .salaries import MINIMUM_UNCERTAIN, minimum_conflict, minimum_uncertain
from datetime import date, datetime, timezone


USER_CONFIRMED_SKILL_SOURCE = "User confirmed skill"
_SKILL_CATEGORIES = ("skill", "skills")
_SKILL_PREFIX = re.compile(
    r"^(?:(?:hands[- ]on )?experience (?:with|in|using|working with)|skills? in) "
)
_SKILL_SUFFIX = re.compile(
    r" (?:(?:experience|skills?)(?: required| preferred)?|required|preferred)$"
)


def skill_key(statement):
    """Normalize common listing phrasing while retaining skill names and qualifiers."""
    label = " ".join(statement.casefold().split())
    label = label.rstrip(".!?") or label
    return _SKILL_SUFFIX.sub("", _SKILL_PREFIX.sub("", label)) or label


def skills_by_key(confirmed_facts):
    skills = {}
    for fact in confirmed_facts:
        if fact.get("category") in _SKILL_CATEGORIES:
            skills.setdefault(skill_key(fact["text"]), []).append(fact)
    return skills


def skill_evidence(requirements, skills):
    if not skills or not isinstance(requirements, list):
        return {}
    evidence = {}
    for requirement in requirements:
        if not isinstance(requirement, str):
            continue
        matches = skills.get(skill_key(requirement))
        if matches:
            evidence[requirement] = [fact["id"] for fact in matches]
    return evidence


_WORDS = re.compile(r"[\w+#.]+")
_STOP_WORDS = {"and", "the", "with", "for", "of", "in", "a", "to", "or", "at"}
_SHORTLIST_SIZE = 16


def tokens(text):
    return set(_WORDS.findall(text.casefold())) - _STOP_WORDS


def available(facts):
    return [
        f
        for f in facts
        if f.get("confirmed") and not f.get("conflict") and not f.get("retired")
    ]


class FactIndex:
    """Shared by a single batch. No private facts survive across workspace reads."""

    def __init__(self, facts):
        self.confirmed = available(facts)
        self.tokens = [(f["id"], tokens(f["text"])) for f in self.confirmed]
        self.skills = skills_by_key(self.confirmed)
        self.quick_skills = {
            f["id"] for f in self.confirmed
            if f.get("category") in _SKILL_CATEGORIES
            and isinstance(f.get("source"), dict)
            and f["source"].get("name") == USER_CONFIRMED_SKILL_SOURCE
        }


def listing_text(job):
    return " ".join(job.get(key, "") for key in ("title", "employer", "description")).casefold()


def constraints(job, profile, hay=None):
    """Check profile and listing conditions without computing lexical evidence."""
    hard = []
    if job.get("prior_application") in ("submitted", "rejected"):
        hard.append("Prior application recorded as " + job["prior_application"])
    unknown = []
    preferences = []
    for field, jfield in [
        ("roles", "title"),
        ("locations", "location"),
        ("seniority", "seniority"),
        ("arrangements", "work_arrangement"),
    ]:
        wanted = profile.get(field, [])
        actual = job.get(jfield, "")
        if wanted:
            if not actual or actual == "unknown":
                unknown.append(field + " unknown")
            elif not any(x.casefold() in actual.casefold() for x in wanted):
                (
                    hard
                    if field in profile.get("hard", ["roles", "locations"])
                    else preferences
                ).append(field + " outside preferences")
    if profile.get("exclude"):
        if hay is None:
            hay = listing_text(job)
        if any(x.casefold() in hay for x in profile["exclude"]):
            hard.append("Excluded employer, industry or keyword")
    if job.get("eligibility") == "conflict":
        hard.append("Confirmed work-rights conflict")
    elif job.get("eligibility") != "confirmed":
        unknown.append("Work rights / sponsorship need confirmation")
    if profile.get("needs_sponsorship") and job.get("sponsorship") == "no":
        hard.append("Sponsorship required but explicitly unavailable")
    for limit in (profile, profile.get("workspace_salary_floor") or {}):
        conflict = minimum_conflict(job.get("salary"), limit)
        if conflict and conflict not in hard:
            hard.append(conflict)
    if job.get("availability") == "closed":
        hard.append("Vacancy closed")
    if job.get("closes"):
        try:
            if date.fromisoformat(job["closes"][:10]) < date.today():
                hard.append("Deadline passed")
        except ValueError:
            unknown.append("Deadline could not be parsed")
    try:
        age = (
            datetime.now(timezone.utc) - datetime.fromisoformat(job["checked_at"])
        ).total_seconds()
        if age > 86400:
            unknown.append("Listing needs a fresh check")
    except (KeyError, ValueError, TypeError):
        unknown.append("No verified retrieval time")
    if job.get("availability") != "retrieved":
        unknown.append("Availability not verified")
    return hard, unknown, preferences


def salary_notes(job, profile):
    """Non-blocking notes for pay that passes a minimum only through its upper bound."""
    limits = (profile, profile.get("workspace_salary_floor") or {})
    if any(minimum_uncertain(job.get("salary"), limit) for limit in limits):
        return [MINIMUM_UNCERTAIN]
    return []


class _Coverage:
    """Only the length of the fact shortlist affects display order and eligibility."""

    def __init__(self, index):
        self.by_id = {}
        self.by_word = {}
        for position, (fact_id, words) in enumerate(index.tokens):
            self.by_id.setdefault(fact_id, []).append(position)
            for word in words:
                self.by_word.setdefault(word, []).append(position)
        self.limit = min(len(index.tokens), _SHORTLIST_SIZE)

    def count(self, job, hay, linked_ids):
        seen = set()
        for fact_id in linked_ids:
            seen.update(self.by_id.get(fact_id, ()))
        if len(seen) >= self.limit:
            return self.limit
        # The fields are space-separated in listing_text. A title can fill
        # the shortlist before we even casefold a long advert.
        fields = (hay,) if hay is not None else (
            job.get(field, "").casefold() for field in ("title", "employer", "description")
        )
        for field in fields:
            for token in _WORDS.finditer(field):
                hits = self.by_word.get(token.group())
                if hits:
                    seen.update(hits)
                    if len(seen) >= self.limit:
                        return self.limit
        return len(seen)


def _assess(job, profile, index, coverage=None):
    hay = listing_text(job) if index.confirmed and (coverage is None or profile.get("exclude")) else None
    hard, unknown, preferences = constraints(job, profile, hay)
    evidence = []
    confirmed_tokens = index.tokens
    requirements = job.get("requirements", [])
    matched_skills = skill_evidence(requirements, index.skills)
    quick_skill_ids = index.quick_skills
    records = job.get("requirement_evidence")
    linked_ids = set()
    for req in requirements:
        words = tokens(req)
        record = records.get(req) if isinstance(records, dict) else None
        ids = record.get("fact_ids") if isinstance(record, dict) else None
        direct = (
            {fact_id for fact_id in ids if isinstance(fact_id, str)}
            if isinstance(ids, list)
            else set()
        )
        supported = direct | set(matched_skills.get(req, []))
        linked_ids.update(supported)
        hits = [
            fact_id
            for fact_id, fact_tokens in confirmed_tokens
            if fact_id in supported or (
                fact_id not in quick_skill_ids
                and words and len(words & fact_tokens) / len(words) >= 0.5
            )
        ]
        if any(fact_id in direct for fact_id in hits):
            assessment = "User supplied evidence; verify full requirement"
        elif hits:
            assessment = "Related text; verify full requirement"
        else:
            assessment = "No confirmed evidence"
        evidence.append(
            {
                "requirement": req,
                "fact_ids": hits,
                "assessment": assessment,
            }
        )
    details = {}
    if coverage is None:
        hay_tokens = set(_WORDS.findall(hay)) - _STOP_WORDS if hay else set()
        relevant = [
            (fact_id, overlap) for fact_id, fact_tokens in confirmed_tokens
            if (overlap := len(fact_tokens & hay_tokens)) or fact_id in linked_ids
        ]
        relevant.sort(key=lambda item: (item[0] in linked_ids, item[1]), reverse=True)
        details["fact_ids"] = [fact_id for fact_id, _ in relevant[:_SHORTLIST_SIZE]]
        details["reason"] = "Lexical evidence is a starting point for human review, not proof of qualification."
        count = len(details["fact_ids"])
    else:
        count = coverage.count(job, hay, linked_ids)
    gaps = [e["requirement"] for e in evidence if not e["fact_ids"]]
    stretch = bool(gaps) or not requirements
    ready = (
        not hard
        and bool(count)
        and (not stretch or profile.get("include_stretch", False))
        and (not unknown or profile.get("include_unknown", False))
    )
    return {
        "hard_conflicts": hard,
        "unknowns": unknown,
        "preferences": preferences,
        "salary_notes": salary_notes(job, profile),
        "evidence": evidence,
        "gaps": gaps,
        "stretch": stretch,
        "has_matching_facts": bool(count),
        "eligible_for_preparation": ready,
        **details,
    }, count


def match(job, profile, facts):
    index = facts if isinstance(facts, FactIndex) else FactIndex(facts)
    return _assess(job, profile, index)[0]


def ranked(jobs, profile, facts, *, overview=False):
    index = FactIndex(facts)
    coverage = _Coverage(index) if overview else None
    areas = [a.casefold() for a in profile.get("locations", [])]
    scored = []
    for job in jobs:
        m, count = _assess(job, profile, index, coverage)
        m["salary_expectation"] = salary_expectation(job, m)
        location = job.get("location", "").casefold()
        priority = next((i for i, area in enumerate(areas) if area in location), len(areas))
        key = (
            bool(m["hard_conflicts"]),
            not m["eligible_for_preparation"],
            priority,
            len(m["gaps"]),
            -count,
        )
        scored.append((key, {"job": job, "match": m}))
    scored.sort(key=lambda item: item[0])
    return [row for _, row in scored]


def salary_expectation(job, assessment):
    """Bounded advertised-band guidance; never invent a local market benchmark."""
    if job.get("expectation", {}).get("target"):
        return job["expectation"]
    salary = job.get("salary", {})
    if not isinstance(salary, dict):
        salary = {}
    if estimate := salary.get("estimate"):
        return {
            "target": "Confirm the researched salary range with the employer",
            "basis": estimate.get("reason", ""),
            "source": " ".join(estimate.get("sources", [])),
            "confidence": estimate.get("confidence", "low"),
        }
    maximum = salary.get("max", 0)
    if (
        maximum
        and salary.get("basis") == "gross_base"
        and salary.get("currency")
        and salary.get("period")
    ):
        return {
            "target": f"Up to {maximum:g} {salary['currency']} gross base per {salary['period']}",
            "basis": "Advertised upper bound, not a market percentile. "
            + (
                "Stretch fit: discuss the band before quoting the maximum."
                if assessment["stretch"]
                else "Opening negotiation target only; confirm the full requirements and benefits."
            ),
            "source": job.get("url", ""),
            "confidence": "low" if assessment["stretch"] else "medium",
        }
    return {
        "target": "Unresolved — request the employer band or add comparable local salary evidence",
        "basis": "No comparable gross-base band is available; no precise expectation invented.",
        "source": job.get("url", ""),
        "confidence": "low",
    }
