"""Compose letter paragraphs separately from résumé entries and retain their evidence."""

import io
import re
import unicodedata

from .store import digest


REVISION_NEEDED = (
    "Cover letter needs revision. Write an opening for this vacancy, develop a confirmed "
    "example in paragraphs and add a short close. Save a new version before applying."
)


def paragraph_issue(paragraphs):
    if not isinstance(paragraphs, list) or len(paragraphs) < 3:
        return "Give the letter an opening paragraph, an example and a closing paragraph."
    if len(paragraphs) > 200:
        return "Shorten the cover letter to one readable page."
    for paragraph in paragraphs:
        if not isinstance(paragraph, str) or not paragraph.strip() or len(paragraph) > 4000:
            return "Each cover-letter paragraph must contain readable text."
        if ("\n" in paragraph or "\r" in paragraph or "—" in paragraph or "---" in paragraph
                or re.match(r"\s*(?:[•▪‣*–-]|\d+[.)]\s)", paragraph)
                or "my relevant experience includes:" in paragraph.casefold()):
            return "Use separate prose paragraphs and rewrite bullets, list introductions and em dashes."
    if sum(map(len, paragraphs)) > 40000:
        return "Shorten the cover letter to one readable page."
    if not any(re.search(r'[.!?][”"]?\s+\S', paragraph) for paragraph in paragraphs[1:-1]):
        return "Develop a specific example across connected sentences in a body paragraph."
    return None


def authored(content, facts):
    if not isinstance(content, dict) or set(content) != {"paragraphs", "fact_ids"}:
        raise ValueError("Supply cover_letter with paragraphs and supporting fact_ids.")
    paragraphs = content["paragraphs"]
    if problem := paragraph_issue(paragraphs):
        raise ValueError(problem)
    fact_ids = content["fact_ids"]
    selected = {fact["id"] for fact in facts}
    if (not isinstance(fact_ids, list) or not fact_ids
            or any(not isinstance(i, str) or i not in selected for i in fact_ids)
            or len(set(fact_ids)) != len(fact_ids)):
        raise ValueError("Choose confirmed facts from this application's selection to support the cover letter.")
    return [p.strip() for p in paragraphs], list(fact_ids)


def letter_label(value):
    return re.sub(r"\s*(?:—|---)\s*", ", ", value.strip()).rstrip("., ")


def example_sentence(fact):
    """Turn a complete résumé action into first-person prose. Leave fragments for the writer."""
    if fact.get("category", "experience").casefold() in {"skill", "skills", "language", "education"}:
        return ""
    text = " ".join(fact["text"].split()).strip()
    if not text or any(dash in text for dash in ("—", "---")):
        return ""
    if re.match(r"^I(?:\s|['’])", text):
        return text.rstrip(".") + "."
    first = text.partition(" ")[0].casefold()
    if first not in ACTION_VERBS:
        return ""
    subject = "I"
    if association := fact.get("association"):
        subject = f"At {letter_label(association)}, I"
    return f"{subject} {text[0].lower() + text[1:]}".rstrip(".") + "."


ACTION_VERBS = frozenset("""
    built led ran wrote taught drove oversaw delivered designed developed maintained
    supported coordinated managed implemented tested prepared processed reviewed migrated
    gathered demonstrated resolved created documented analysed analyzed installed automated
    introduced organized organised handled trained investigated improved launched operated
    build lead manage develop deliver design maintain support coordinate
""".split())


def matching_example(job, examples):
    for requirement in job.get("requirements", []):
        topic = requirement.strip().rstrip(".")
        if not topic or len(topic.split()) > 8 or not re.fullmatch(r"[\w+#./ -]+", topic):
            continue
        for fact, sentence in examples:
            if re.search(r"(?<!\w)" + re.escape(topic) + r"(?!\w)", fact["text"], re.I):
                return topic, fact, sentence
    return None


def compose(job, facts, content=None):
    if content is not None:
        paragraphs, ids = authored(content, facts)
        return paragraphs, {"source": "authored", "fact_ids": ids}

    # Offline preparation may have only skill labels or fragments. Keep it a working
    # draft, using only statements we can express without guessing what happened.
    opening = f"I'm applying for the {letter_label(job['title'])} position at {letter_label(job['employer'])}."
    candidates = [(fact, s) for fact in facts if (s := example_sentence(fact))]
    examples = candidates[:1]
    # Use a short, published requirement only when it occurs verbatim in an
    # actual work example. A related keyword or a guessed motivation is insufficient.
    match = matching_example(job, candidates)
    if match:
        topic, fact, sentence = match
        association = fact.get("association")
        context = f" at {letter_label(association)}" if association else ""
        opening += f" Your posting mentions {topic}, which was part of my work{context}."
        examples = [(fact, sentence)]
        if association:
            related = next(((f, s) for f, s in candidates if f.get("association") == association and s != sentence), None)
            if related:
                f, s = related
                prefix = f"At {letter_label(association)}, I "
                examples.append((f, "I also " + s[len(prefix):] if s.startswith(prefix) else s))
    paragraphs = [opening, *([" ".join(s for _, s in examples)] if examples else []),
                  "Thank you for considering my application. I would welcome a conversation about the role."]
    source = "matched examples" if match and not paragraph_issue(paragraphs) else "working draft"
    return paragraphs, {"source": source, "fact_ids": [f["id"] for f, _ in examples]}


def needs_revision(evidence, pdf_hash):
    review = evidence.get("cover_letter", {})
    selected = {f["id"] for f in evidence.get("facts", []) if f.get("confirmed") and not f.get("retired") and not f.get("conflict")}
    return not (pdf_hash and isinstance(review, dict) and review.get("source") in ("authored", "edited", "matched examples")
                and review.get("pdf_sha256") == pdf_hash and isinstance(review.get("fact_ids"), list)
                and review["fact_ids"] and all(isinstance(i, str) and i in selected for i in review["fact_ids"]))


def letter_paragraphs(reader, word):
    from docx import Document
    if word:
        doc = Document(io.BytesIO(word))
        lines = [("• " if p.style.name == "List Bullet" else "") + p.text.strip() for p in doc.paragraphs]
    else:
        layout = "\n".join(p.extract_text(extraction_mode="layout") for p in reader.pages)
        lines = [" ".join(p.split()) for p in re.split(r"\n\s*\n", layout)]
    start = next((i + 1 for i, line in enumerate(lines) if re.match(r"^(Dear|Hello)\b", line, re.I)), len(lines))
    end = next((i for i in range(start, len(lines)) if re.match(
        r"^(?:(?:kind|best|warm) regards|regards|sincerely|yours (?:sincerely|faithfully|truly)|best wishes)\b",
        lines[i], re.I)), len(lines) - 1)
    return [p for p in lines[start:end] if p]


def record_edit(evidence, files, previous_pdf, previous_word):
    """Keep the cited examples for an unchanged body. Match rewritten examples afresh."""
    from pypdf import PdfReader

    def normalized(text):
        return "".join(unicodedata.normalize("NFKC", text).split())
    pdf = files["cover-letter.pdf"]
    reader = PdfReader(io.BytesIO(pdf))
    paragraphs = letter_paragraphs(reader, files.get("cover-letter.docx"))
    body = " ".join(paragraphs[1:-1])
    ids = []
    if previous_pdf and not needs_revision(evidence, digest(previous_pdf)):
        previous = letter_paragraphs(PdfReader(io.BytesIO(previous_pdf)), previous_word)
        if normalized(" ".join(previous[1:-1])) == normalized(body):
            ids = evidence["cover_letter"]["fact_ids"]
    if not ids:
        # A company name alone says nothing about which work the applicant did.
        # Only match complete phrases from the selected fact, including clauses
        # that the writer has split into two sentences.
        words = " " + " ".join(re.findall(r"\w+", body.casefold())) + " "
        for fact in evidence.get("facts", []):
            if not fact.get("confirmed") or fact.get("retired") or fact.get("conflict"):
                continue
            clauses = re.split(r"\band\b|[;.!?]", fact["text"].casefold())
            phrases = [" ".join(re.findall(r"\w+", clause)) for clause in clauses]
            if any(" " in phrase and f" {phrase} " in words for phrase in phrases):
                ids.append(fact["id"])
    output = normalized("\n".join(page.extract_text() or "" for page in reader.pages))
    valid = (ids and not paragraph_issue(paragraphs) and len(reader.pages) == 1
             and all(normalized(p) in output for p in paragraphs))
    evidence["cover_letter"] = {"source": "edited" if valid else "working draft",
                                "fact_ids": ids, "pdf_sha256": digest(pdf)}
