"""Compare one answer with its labels and with the printed CVs."""

import re
from dataclasses import dataclass
from typing import Any

import pymupdf

from benchmark.corpus import Case, Printed
from evidence.text import fold


@dataclass(frozen=True)
class Score:
    case: Case
    cited: int
    relevant_cited: int
    labeled_found: int
    citation_errors: int
    claimed: list[str]

    @property
    def unsupported(self) -> list[str]:
        """CVs shown as matching although no job, course or project supports it."""
        return [cv for cv in self.claimed if cv not in self.case.supports]

    @property
    def missed(self) -> list[str]:
        return [cv for cv in self.case.supports if cv not in self.claimed]


def score(
    case: Case,
    results: dict[str, Any],
    corpus: dict[str, list[Printed]],
    files: dict[str, bytes],
) -> Score:
    citations = results["citations"]
    found = [
        [label for label in case.relevant if holds(citation, *label)]
        for citation in citations
    ]
    return Score(
        case=case,
        cited=len(citations),
        relevant_cited=sum(map(bool, found)),
        labeled_found=len({tuple(label) for labels in found for label in labels}),
        citation_errors=sum(
            misplaced(c, corpus[c["source_id"]], files[c["source_id"]])
            for c in citations
        ),
        claimed=sorted(f["source_id"] for f in results["findings"] if f["matches"]),
    )


def holds(citation: dict[str, Any], cv: str, line: str) -> bool:
    return citation["source_id"] == cv and any(
        same(shown, line) for shown in citation["text"].splitlines()
    )


def same(shown: str, line: str) -> bool:
    """The shown line is the printed one. A redacted word may stand for any text."""
    pattern = ".+".join(map(re.escape, re.split(r"\[\w+\]", fold(shown))))
    return bool(re.fullmatch(pattern, fold(line)))


def misplaced(citation: dict[str, Any], lines: list[Printed], file: bytes) -> bool:
    """The page, section, quote or highlight differs from the PDF."""
    shown = citation["text"].splitlines()
    page, section = citation["page"], citation["section"]
    if len(shown) != len(citation["boxes"]):
        return True
    with pymupdf.open(stream=file, filetype="pdf") as document:
        under = [
            document[page - 1].get_textbox(pymupdf.Rect(box) + (-1, -1, 1, 1))
            for box in citation["boxes"]
        ]
    return not all(
        any(
            same(quote, line.text) and (line.page, line.section) == (page, section)
            for line in lines
        )
        and same(quote, " ".join(marked.split()))
        for quote, marked in zip(shown, under, strict=True)
    )
