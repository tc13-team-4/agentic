"""The labels point at printed lines, and scoring catches wrong evidence."""

from typing import Any

import pytest

from benchmark.corpus import Printed, cases, cvs, pdf
from benchmark.score import score
from evidence.extract import extract


def test_every_label_quotes_a_printed_line() -> None:
    printed = {(cv, line.text) for cv, lines in cvs().items() for line in lines}
    labeled = cases()
    assert 20 <= len(labeled) <= 30
    assert len({case.id for case in labeled}) == len(labeled)
    for case in labeled:
        assert {tuple(label) for label in case.relevant} <= printed, case.id
        assert set(case.supports) <= {cv for cv, _ in case.relevant}, case.id


def answer(name: str, **changes: object) -> dict[str, Any]:
    """A result that cites the passage of one CV that mentions Spark."""
    passage = next(
        p for p in extract(pdf(cvs()[name])).passages if "spark" in p.search_text
    )
    citation = {
        "source_id": name,
        "page": passage.page,
        "section": passage.section,
        "text": passage.content,
        "boxes": passage.boxes,
    }
    finding = {"source_id": name, "matches": True}
    return {"citations": [citation | changes], "findings": [finding]}


@pytest.mark.parametrize(
    ("changes", "errors"),
    [
        ({}, 0),
        ({"page": 2}, 1),
        ({"section": "training"}, 1),
        ({"text": "Spark expert"}, 1),
        ({"boxes": [[0, 0, 5, 5]]}, 1),
    ],
)
def test_a_misplaced_citation_is_an_error(
    changes: dict[str, object], errors: int
) -> None:
    corpus = {
        name: lines + [Printed("Second page", 2, "other", "helv", 10)]
        for name, lines in cvs().items()
        if name == "CV-9610"
    }
    files = {name: pdf(lines) for name, lines in corpus.items()}
    case = next(c for c in cases() if c.id == "spark-en")
    result = score(case, answer("CV-9610", **changes), corpus, files)
    assert result.citation_errors == errors
    assert (result.unsupported, result.missed) == ([], [])


def test_a_match_without_support_is_an_unsupported_claim() -> None:
    corpus = cvs()
    files = {name: pdf(lines) for name, lines in corpus.items()}
    case = next(c for c in cases() if c.id == "kubernetes-en")
    result = score(case, answer("CV-9610"), corpus, files)
    assert (result.unsupported, result.relevant_cited) == (["CV-9610"], 0)
