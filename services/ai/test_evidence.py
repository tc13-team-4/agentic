"""Synthetic CVs only. Uses the deterministic hash-1 embedder, never BGE-M3."""

import io
import json
from collections.abc import Sequence

import pymupdf
import pytest

from evidence import worker
from evidence.embed import DIMENSIONS, HashEmbedder, load
from evidence.extract import extract, heading
from evidence.redact import redact
from evidence.text import fold

NAME = ("Zelphine", "Quarterbridge")
PERSONAL = [
    *NAME,
    "zelphine.q@example.org",
    "+33 6 12 34 56 78",
    "0555 12 34 56",
    "12 rue des Lilas",
    "75011 Paris",
    "14/03/1996",
    "Française",
    "AB1234567",
    "linkedin.com/in/zq-synthetic",
    "github.com/zq-synthetic",
]


def cv(lines_by_page: list[list[tuple[str, float]]], footer: str = "") -> bytes:
    document = pymupdf.open()
    for lines in lines_by_page:
        page = document.new_page()
        y = 60.0
        for text, size in lines:
            page.insert_text((60, y), text, fontsize=size)
            y += size + 10
        if footer:
            page.insert_text((60, page.rect.height - 20), footer, fontsize=8)
    # A photo on the first page.
    photo = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 8, 8), False)
    document[0].insert_image(pymupdf.Rect(450, 40, 530, 120), pixmap=photo)
    data: bytes = document.tobytes()
    return data


ENGLISH = cv(
    [
        [
            (f"{NAME[0]} {NAME[1]}", 22),
            ("zelphine.q@example.org | +33 6 12 34 56 78", 10),
            ("Address: 12 rue des Lilas, 75011 Paris", 10),
            ("Date of birth: 14/03/1996", 10),
            ("Nationality: Française", 10),
            ("Passport: AB1234567", 10),
            ("linkedin.com/in/zq-synthetic  github.com/zq-synthetic", 10),
            ("Work Experience", 14),
            ("Reporting analyst, telecom operator, 2019 - 2021", 10),
            ("Built Power BI dashboards for network quality reporting.", 10),
            (f"Mentored by the team lead; contact {NAME[0]} at 0555 12 34 56.", 10),
            ("Education", 14),
            ("Master in statistics, 2017 - 2019", 10),
            ("Projects", 14),
            ("E-banking survey analysis during a hackathon.", 10),
        ],
        [
            ("Skills", 14),
            ("Python, SQL, Power BI, Excel", 10),
        ],
    ],
    footer=f"{NAME[0]} {NAME[1]} - CV",
)

FRENCH = cv(
    [
        [
            (f"{NAME[1]} {NAME[0]}", 20),
            ("Né le 14/03/1996 à Lyon", 10),
            ("Tél : 0555 12 34 56", 10),
            ("Expérience professionnelle", 14),
            ("Scripts de contrôle des transactions bancaires, 2020 - 2022", 10),
        ],
        [
            ("Projets", 14),
            ("Projet d'analyse de l'attrition des employés avec Power BI.", 10),
            ("Compétences", 14),
            ("SQL, Python", 10),
        ],
    ]
)


class Recording(HashEmbedder):
    def __init__(self) -> None:
        self.inputs: list[str] = []

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        self.inputs.extend(texts)
        return super().embed(texts)


def indexed(data: bytes) -> tuple[list[dict[str, object]], list[str]]:
    embedder = Recording()
    source = io.BytesIO(len(data).to_bytes(8) + data + (0).to_bytes(8))
    sink = io.BytesIO()
    worker.serve(source, sink, embedder)
    first, reply = sink.getvalue().decode().splitlines()
    assert json.loads(first) == {"pipeline": "x2.r1/hash-1"}
    body = json.loads(reply)
    assert body["status"] == "indexed"
    return body["passages"], embedder.inputs


@pytest.mark.parametrize("data", [ENGLISH, FRENCH])
def test_no_personal_detail_reaches_the_embedder_the_index_or_excerpts(
    data: bytes,
) -> None:
    passages, inputs = indexed(data)
    assert inputs == [p["content"] for p in passages]
    stored = json.dumps(passages, ensure_ascii=False)
    for detail in PERSONAL:
        assert fold(detail) not in fold(stored), detail
    assert "CV-" not in stored
    for vector in (p["embedding"] for p in passages):
        assert isinstance(vector, list) and len(vector) == DIMENSIONS


def test_sections_pages_and_boxes_are_kept_with_the_evidence() -> None:
    passages, _ = indexed(ENGLISH)
    where = {
        (p["section"], p["page"])
        for p in passages
        if "power bi" in str(p["search_text"])
    }
    assert where == {("experience", 1), ("skills", 2)}
    sections = {str(p["search_text"]): p["section"] for p in passages}
    assert next(s for t, s in sections.items() if "hackathon" in t) == "projects"
    assert next(s for t, s in sections.items() if "statistics" in t) == "training"
    for passage in passages:
        boxes = passage["boxes"]
        assert isinstance(boxes, list) and boxes
        x0, y0, x1, y1 = boxes[0]
        assert 0 <= x0 < x1 <= float(str(passage["page_width"]))
        assert 0 <= y0 < y1 <= float(str(passage["page_height"]))
    mentored = next(p for p in passages if "mentored" in str(p["search_text"]))
    assert "[name]" in str(mentored["content"])
    assert "[phone]" in str(mentored["content"])
    # Date ranges are not taken for phone numbers.
    assert "2019 - 2021" in str(passages[0]["content"])


def test_french_cvs_keep_their_evidence_and_sections() -> None:
    passages, _ = indexed(FRENCH)
    found = {(p["section"], p["page"]) for p in passages}
    assert ("experience", 1) in found and ("projects", 2) in found
    assert any("bancaires" in str(p["search_text"]) for p in passages)


def test_headings_in_both_languages() -> None:
    assert heading("EXPÉRIENCES PROFESSIONNELLES") == "experience"
    assert heading("Formation :") == "training"
    assert heading("Projets académiques") == "projects"
    assert heading("Compétences techniques") == "skills"
    assert heading("Built Power BI dashboards for network quality") is None


def test_redaction_keeps_years_and_removes_contacts() -> None:
    text = redact("2018 - 2019 2020, call 06 12 34 56 78, a@b.fr", set())
    assert text == "2018 - 2019 2020, call [phone], [email]"


def test_unreadable_files_fail_without_content() -> None:
    assert extract(b"%PDF-1.4 broken").status == "failed"
    empty = pymupdf.open()
    empty.new_page()
    assert extract(empty.tobytes()).status == "no_text"


def test_hash_embedder_is_deterministic_unit_length() -> None:
    embedder = load("hash-1")
    assert embedder and embedder.name == "hash-1"
    a, b = embedder.embed(["Power BI banking", "Power BI banking"])
    assert a == b and abs(sum(v * v for v in a) - 1) < 1e-9
    assert load("off") is None


def entries(lines: list[tuple[str, float]]) -> list[tuple[str, int | None, str]]:
    result = extract(cv([[("Avery Synthname", 22), *lines]]))
    return [(p.section, p.entry, p.search_text) for p in result.passages]


def together(found: list[tuple[str, int | None, str]], *terms: str) -> set[str]:
    """Sections with one entry that contains every term."""
    texts: dict[tuple[str, int], str] = {}
    for section, entry, text in found:
        if entry is not None:
            texts[section, entry] = texts.get((section, entry), "") + " " + text
    return {s for (s, _), text in texts.items() if all(t in text for t in terms)}


def test_only_the_banking_job_joins_python_and_banking() -> None:
    english = entries(
        [
            ("Work Experience", 14),
            ("Data engineer, Synthetic Bank", 10),
            ("2020 - 2022", 10),
            ("- Python scripts for payment checks", 10),
            ("Reporting analyst, telecom operator", 10),
            ("2018 - 2020", 10),
            ("- Network dashboards", 10),
            ("Education", 14),
            ("Python course, 2017", 10),
            ("Projects", 14),
            ("- Python chess game", 10),
            ("- Survey about banking habits", 10),
            ("Skills", 14),
            ("Python, banking", 10),
        ]
    )
    assert together(english, "python", "bank") == {"experience"}
    assert not together(english, "python", "telecom")
    assert [entry for section, entry, _ in english if section == "skills"] == [None]
    # The title above its dates belongs to that job, not to the one before.
    assert together(english, "telecom", "dashboards") == {"experience"}

    french = entries(
        [
            ("Expérience professionnelle", 14),
            ("Janvier 2021 - présent : ingénieur données, Banque Fictive", 10),
            ("Contrôles des virements en Python", 10),
            ("Depuis 2019 : analyste, opérateur télécom", 10),
            ("Tableaux de bord", 10),
            ("Formation", 14),
            ("Cours de Python, 2018", 10),
        ]
    )
    assert together(french, "python", "banque") == {"experience"}
    assert not together(french, "python", "telecom")


def test_a_training_or_a_separate_project_never_joins_the_job() -> None:
    found = entries(
        [
            ("Work Experience", 14),
            ("Teller, Synthetic Bank, 2019 - 2021", 10),
            ("Customer service at the counter", 10),
            ("Training", 14),
            ("Python certification, 2022", 10),
            ("Projects", 14),
            ("Python chess game", 10),
        ]
    )
    assert not together(found, "python", "bank")


def test_unclear_layouts_split_rather_than_merge() -> None:
    found = entries(
        [
            ("Projects", 14),
            ("During my studies I built", 10),
            ("Fraud detection for a bank", 10),
            ("Python chess game", 10),
        ]
    )
    assert len({entry for _, entry, _ in found}) == 3


def test_an_undated_project_is_not_joined_to_the_dated_one_above() -> None:
    found = entries(
        [
            ("Projects", 14),
            ("Fraud detection for a bank, 2021", 10),
            ("- Rules written in SQL", 10),
            ("Python chess game", 10),
        ]
    )
    assert together(found, "sql", "bank") == {"projects"}
    assert not together(found, "python", "bank")


def test_larger_titles_open_jobs_without_dates() -> None:
    found = entries(
        [
            ("Work Experience", 14),
            ("Synthetic Bank", 12),
            ("Payment checks in Python for every branch", 10),
            ("Synthetic Telecom", 12),
            ("Network dashboards in Power BI for operations", 10),
        ]
    )
    assert together(found, "python", "bank") == {"experience"}
    assert not together(found, "power bi", "bank")


def test_an_entry_continues_on_the_next_page() -> None:
    result = extract(
        cv(
            [
                [
                    ("Avery Synthname", 22),
                    ("Work Experience", 14),
                    ("Analyst, Synthetic Bank, 2020 - 2022", 10),
                ],
                [("Payment checks in Python", 10)],
            ]
        )
    )
    assert [(p.page, p.entry) for p in result.passages] == [(1, 0), (2, 0)]
