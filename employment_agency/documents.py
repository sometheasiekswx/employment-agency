"""Documents contain only confirmed selected facts and neutral application prose."""

from pathlib import Path
from html import escape
from email.message import EmailMessage
from email.policy import SMTP
import json
from . import cover_letters
from .store import encode, digest

FILES = (
    "resume.pdf",
    "cover-letter.pdf",
    "resume.docx",
    "cover-letter.docx",
    "resume.tex",
    "cover-letter.tex",
    "application.eml",
    "evidence.json",
    "resume.txt",
    "cover-letter.txt",
)


def tex_escape(s):
    table = {
        "\\": r"\textbackslash{}",
        "{": r"\{",
        "}": r"\}",
        "$": r"\$",
        "&": r"\&",
        "#": r"\#",
        "%": r"\%",
        "_": r"\_",
        "~": r"\textasciitilde{}",
        "^": r"\textasciicircum{}",
    }
    return "".join(table.get(c, c) for c in s)


def render(directory, identity, job, facts, evidence, template="navy", *, cover_letter=None):
    p = Path(directory)
    p.mkdir(parents=True, exist_ok=False)
    name = identity.get("name", "").strip()
    if not name:
        raise ValueError("Add your name before generating")
    if not facts or any(
        not f.get("confirmed") or f.get("conflict") or f.get("retired") for f in facts
    ):
        raise ValueError("Only confirmed, conflict-free facts can be used")
    contact = " | ".join(
        identity.get(k, "") for k in ("email", "phone") if identity.get(k)
    )
    location = identity.get("location", "")
    target = f"{job['title']} - {job['employer']}"
    resume = [
        ("title", name),
        ("contact", location),
        ("contact", contact),
    ]
    groups = {}
    for f in facts:
        label = (
            " — ".join(x for x in [f.get("association", ""), f.get("dates", "")] if x)
            or f.get("category", "Experience").title()
        )
        groups.setdefault(label, []).append(f["text"])
    for label, texts in groups.items():
        resume.append(("heading", label))
        resume.extend(("bullet", t) for t in texts)
    resume.extend(
        [("heading", "Languages"), ("text", identity["languages"])]
        if identity.get("languages")
        else []
    )
    paragraphs, letter_evidence = cover_letters.compose(job, facts, cover_letter)
    letter = [
        ("title", name),
        ("contact", location),
        ("contact", contact),
        ("heading", "Application for " + cover_letters.letter_label(target)),
        ("text", "Dear Hiring Team,"),
        *(("text", paragraph) for paragraph in paragraphs),
        ("text", "Kind regards,"),
        ("text", name),
    ]
    for stem, blocks, limit in [("resume", resume, 2), ("cover-letter", letter, 1)]:
        render_blocks(p, stem, blocks, limit, template)
    letter_evidence["pdf_sha256"] = digest((p / "cover-letter.pdf").read_bytes())
    write_email_draft(
        p,
        "Application for " + target + " - " + name,
        f"Dear Hiring Team,\n\nPlease find my resume and cover letter attached for the {job['title']} position. I would welcome the opportunity to discuss my suitability.\n\nKind regards,\n{name}\n{contact}",
        sender=identity.get("email"),
        recipient=job.get("email"),
    )
    (p / "evidence.json").write_bytes(
        encode(
            {
                "job": job,
                "facts": facts,
                "matching": evidence,
                "cover_letter": letter_evidence,
                "template": template,
                "notice": "User review required. No ATS guarantee.",
            }
        )
    )
    (p / "checksums.json").write_bytes(
        encode({f: digest((p / f).read_bytes()) for f in FILES})
    )


def write_email_draft(p, subject, body, *, sender=None, recipient=None):
    msg = EmailMessage(policy=SMTP)
    if recipient:
        msg["To"] = recipient
    msg["Subject"] = subject
    if sender:
        msg["From"] = sender
    msg["X-Unsent"] = "1"
    msg.set_content(body)
    for filename in ("resume.pdf", "cover-letter.pdf"):
        msg.add_attachment(
            (p / filename).read_bytes(),
            maintype="application",
            subtype="pdf",
            filename=filename,
        )
    (p / "application.eml").write_bytes(msg.as_bytes())


def intact(p):
    try:
        return json.loads((p / "checksums.json").read_text(encoding="utf-8")) == {
            f: digest((p / f).read_bytes()) for f in FILES
        }
    except (OSError, ValueError):
        return False


def render_blocks(p, stem, blocks, limit, template="navy", *, approved_pdf=None):
    """Render user-editable semantic blocks using the same standard template."""
    from docx import Document
    from docx.enum.style import WD_STYLE_TYPE
    from docx.shared import Mm, Pt, RGBColor

    color = "17384D" if template == "navy" else "222222"
    letter = stem == "cover-letter"
    (p / (stem + ".txt")).write_text(
        "\n\n".join(t for _, t in blocks), encoding="utf-8"
    )
    d = Document()
    d.styles.add_style("Contact", WD_STYLE_TYPE.PARAGRAPH)
    section = d.sections[0]
    section.top_margin = section.bottom_margin = Mm(23 if letter else 17)
    section.left_margin = section.right_margin = Mm(23 if letter else 18)
    d.styles["Normal"].font.name = "Calibri"
    d.styles["Normal"].font.size = Pt(11.5 if letter else 10)
    if letter:
        d.styles["Normal"].paragraph_format.line_spacing = 1.25
        d.styles["Normal"].paragraph_format.space_after = Pt(10)
        d.styles["Contact"].paragraph_format.space_after = Pt(2)
    for typ, text in blocks:
        para = d.add_paragraph(
            text,
            "Title"
            if typ == "title"
            else "Heading 2"
            if typ == "heading"
            else "List Bullet"
            if typ == "bullet"
            else "Contact" if typ == "contact" else None,
        )
        if typ in ("title", "heading"):
            para.runs[0].font.color.rgb = RGBColor.from_string(color)
    d.save(p / (stem + ".docx"))
    pdf_path = p / (stem + ".pdf")
    if approved_pdf is None:
        _render_pdf(pdf_path, blocks, limit, color)
    else:
        pdf_path.write_bytes(approved_pdf)
    tex = (
        (r"\documentclass[11pt,a4paper]{article}" if letter else r"\documentclass[10pt,a4paper]{article}")
        + "\n"
        + r"\usepackage[T1]{fontenc}\usepackage[utf8]{inputenc}"
        + (r"\usepackage[margin=23mm]{geometry}\linespread{1.08}" if letter else r"\usepackage[margin=18mm]{geometry}")
        + r"\usepackage{xcolor}\definecolor{navy}{HTML}{"
        + color
        + "}\n"
        + r"\setlength{\parindent}{0pt}"
        + (r"\setlength{\parskip}{10pt}" if letter else r"\setlength{\parskip}{7pt}")
        + r"\begin{document}"
        + "\n"
    )
    for typ, text in blocks:
        text = tex_escape(text)
        tex += (
            (
                r"{\LARGE\bfseries\color{navy} " + text + "}"
                if typ == "title"
                else r"{\large\bfseries\color{navy} " + text + "}"
                if typ == "heading"
                else text
            )
            + r"\par"
            + "\n"
        )
    (p / (stem + ".tex")).write_text(
        tex + r"\end{document}" + "\n", encoding="utf-8"
    )


def _render_pdf(path, blocks, limit, color):
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.colors import HexColor
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.enums import TA_LEFT
    from pypdf import PdfReader

    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            "Contact", parent=styles["Normal"], fontSize=9, leading=12, spaceAfter=3
        )
    )
    styles["Title"].textColor = HexColor("#" + color)
    styles["Heading2"].textColor = HexColor("#" + color)
    letter = path.stem == "cover-letter"
    styles["Normal"].fontSize = 11.5 if letter else 10
    styles["Normal"].leading = 16.5 if letter else 13
    if letter:
        styles["Title"].alignment = TA_LEFT
    story = []
    for typ, text in blocks:
        sty = styles[
            "Title"
            if typ == "title"
            else "Heading2"
            if typ == "heading"
            else "Contact"
            if typ == "contact"
            else "Normal"
        ]
        story.append(
            Paragraph(
                escape(text), sty, bulletText="•" if typ == "bullet" else None
            )
        )
        story.append(Spacer(1, 10 if letter and typ == "text" else 5))
    SimpleDocTemplate(
        str(path),
        pagesize=A4,
        leftMargin=65 if letter else 51,
        rightMargin=65 if letter else 51,
        topMargin=62 if letter else 48,
        bottomMargin=62 if letter else 48,
    ).build(story)
    reader = PdfReader(path)
    pages = len(reader.pages)
    extracted = " ".join(page.extract_text() for page in reader.pages)

    def squash(value):
        return "".join(value.split()).replace("–", "-").replace("—", "-")

    if any(squash(t) not in squash(extracted) for _, t in blocks):
        raise ValueError(
            "PDF font cannot faithfully render this text. Use Latin-script text or configure a Unicode-capable template before applying."
        )
    if pages > limit:
        raise ValueError(
            f"{path.stem} exceeds {limit} pages; shorten confirmed facts or select fewer facts"
        )
