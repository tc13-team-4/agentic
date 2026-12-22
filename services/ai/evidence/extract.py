"""Split a CV into redacted passages with page, section and highlight boxes."""

import re
from collections import Counter
from dataclasses import dataclass
from typing import Any, Literal

import pymupdf
from pydantic import BaseModel, Field

from evidence import redact
from evidence.text import fold

VERSION = "x1." + redact.VERSION

Section = Literal["experience", "training", "projects", "skills", "other"]
Status = Literal["indexed", "no_text", "failed"]

PASSAGE_CHARS = 700
MARGIN = 0.07
NAME_LABEL = re.compile(r"^\W*(?:nom|prenoms?|name|first name|last name|surname)\W*:")

PATTERNS: dict[Section, str] = {
    "experience": (
        r"(?:work |professional |relevant )?experiences?(?: professionnelles?)?|"
        r"employment(?: history)?|work history|career|parcours professionnel|"
        r"experiences? de travail|stages?(?: et experiences?)?|internships?"
    ),
    "training": (
        r"education|formations?(?: academiques?| et diplomes?)?|training|"
        r"diplomes?|etudes|cursus(?: academique)?|scolarite|academic background|"
        r"certifications?|certificats?|qualifications|parcours academique"
    ),
    "projects": (
        r"(?:academic |personal |selected |key |side )?projects?|"
        r"projets?(?: academiques?| personnels?| realises?| universitaires?)?|"
        r"realisations|hackathons?|portfolio"
    ),
    "skills": (
        r"(?:technical |key |core |it )?skills|competences(?: techniques?| cles?)?|"
        r"outils|tools|logiciels|technologies|savoir-faire|expertise|"
        r"langages?(?: de programmation)?|programming languages"
    ),
    "other": (
        r"languages|langues|interests|centres? d.interets?|loisirs|hobbies|"
        r"references|profil|profile|summary|resume|about me|a propos|objectifs?|"
        r"activites?(?: extra-?professionnelles?)?|benevolat|volunteering|"
        r"informations? personnelles?|personal (?:details|information)|contact"
    ),
}
HEADINGS = [(s, re.compile(rf"^(?:{p})$")) for s, p in PATTERNS.items()]


class Passage(BaseModel, extra="forbid"):
    ordinal: int
    page: int = Field(ge=1)
    section: Section
    content: str = Field(min_length=1, max_length=2000)
    search_text: str
    boxes: list[tuple[float, float, float, float]]
    page_width: float
    page_height: float


class Extracted(BaseModel, extra="forbid"):
    status: Status
    passages: list[Passage] = []
    withheld: int = 0


@dataclass
class Line:
    page: int
    text: str
    box: tuple[float, float, float, float]
    size: float
    width: float
    height: float


def heading(text: str) -> Section | None:
    folded = re.sub(r"[^a-z' -]", "", fold(text)).strip(" -")
    if not folded or len(folded.split()) > 6:
        return None
    return next((s for s, pattern in HEADINGS if pattern.match(folded)), None)


def lines_of(document: Any) -> list[Line]:
    found = []
    for number in range(document.page_count):
        page = document[number]
        width, height = float(page.rect.width), float(page.rect.height)
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                spans = line.get("spans", [])
                text = " ".join("".join(s["text"] for s in spans).split())
                if any(map(str.isalnum, text)):
                    size = max((float(s["size"]) for s in spans), default=0.0)
                    box = tuple(round(float(v), 1) for v in line["bbox"])
                    found.append(Line(number + 1, text, box, size, width, height))  # type: ignore[arg-type]
    return found


def margin(line: Line) -> bool:
    return line.box[1] < line.height * MARGIN or line.box[3] > line.height * (
        1 - MARGIN
    )


def split(lines: list[Line]) -> Extracted:
    if not lines:
        return Extracted(status="no_text")
    pages = len({line.page for line in lines})
    # Running headers and footers repeat on several pages and often carry the name.
    repeated = Counter(
        re.sub(r"\d+", "", fold(line.text)) for line in lines if margin(line)
    )
    first = [line for line in lines if line.page == 1]
    first_heading = next(
        (i for i, line in enumerate(first) if heading(line.text)), len(first)
    )
    # The contact block: page 1 above its first heading and in the top 40%.
    header = [
        line for line in first[:first_heading] if line.box[3] <= line.height * 0.4
    ]
    names: set[str] = set()
    top = [line for line in first if line.box[1] < line.height * 0.35]
    if top:
        names |= redact.name_tokens(max(top, key=lambda line: line.size).text)
    for line in lines:
        if NAME_LABEL.match(fold(line.text)):
            names |= redact.name_tokens(line.text.split(":", 1)[-1])

    passages: list[Passage] = []
    withheld = 0
    section: Section = "other"
    group: list[Line] = []

    def flush() -> None:
        nonlocal withheld
        if not group:
            return
        content = "\n".join(redact.redact(line.text, names) for line in group)
        group.clear()
        content = content[:2000]
        if redact.leaks(content, names):
            withheld += 1
            return
        if not any(c.isalpha() for c in content.replace("[name]", "")):
            return
        passages.append(
            Passage(
                ordinal=len(passages),
                page=page,
                section=section,
                content=content,
                search_text=fold(content),
                boxes=boxes,
                page_width=width,
                page_height=height,
            )
        )

    page, width, height = 1, 0.0, 0.0
    boxes: list[tuple[float, float, float, float]] = []
    header_ids = {id(line) for line in header}
    for line in lines:
        if id(line) in header_ids:
            continue
        if (
            pages > 1
            and margin(line)
            and repeated[re.sub(r"\d+", "", fold(line.text))] > 1
        ):
            continue
        kind = heading(line.text)
        if kind or line.page != page or sum(len(g.text) for g in group) > PASSAGE_CHARS:
            flush()
            boxes = []
        if kind:
            section = kind
            continue
        if redact.identity_line(line.text):
            continue
        page, width, height = line.page, line.width, line.height
        group.append(line)
        boxes.append(line.box)
    flush()
    return Extracted(status="indexed", passages=passages, withheld=withheld)


def extract(data: bytes) -> Extracted:
    try:
        document = pymupdf.open(stream=data, filetype="pdf")
    except Exception:  # noqa: BLE001 - MuPDF errors share no narrower type
        return Extracted(status="failed")
    with document:
        if document.needs_pass:
            return Extracted(status="failed")
        try:
            return split(lines_of(document))
        except Exception:  # noqa: BLE001 - as above
            return Extracted(status="failed")
