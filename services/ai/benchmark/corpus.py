"""The labeled questions and the synthetic CVs, drawn as PDFs.

`python -m benchmark.corpus <folder>` writes one PDF per CV.
"""

import sys
import tomllib
from dataclasses import dataclass
from pathlib import Path

import pymupdf

from evidence.extract import heading

HERE = Path(__file__).parent
STYLES = {"# ": ("hebo", 20), "## ": ("hebo", 13), "** ": ("hebo", 10)}


@dataclass(frozen=True)
class Printed:
    """One line of a CV, where it is printed and under which section."""

    text: str
    page: int
    section: str
    font: str
    size: int


@dataclass(frozen=True)
class Case:
    id: str
    type: str
    language: str
    question: str
    supports: list[str]
    relevant: list[list[str]]


def cvs() -> dict[str, list[Printed]]:
    data = tomllib.loads((HERE / "cvs.toml").read_text("utf-8"))
    return {name: printed(cv["pages"]) for name, cv in data.items()}


def printed(pages: list[str]) -> list[Printed]:
    lines = []
    section = "other"
    for number, page in enumerate(pages, 1):
        for raw in page.strip().splitlines():
            mark = next((m for m in STYLES if raw.startswith(m)), "")
            text = raw[len(mark) :]
            if mark == "## ":
                section = heading(text) or "other"
            font, size = STYLES.get(mark, ("helv", 10))
            lines.append(Printed(text, number, section, font, size))
    return lines


def cases() -> list[Case]:
    data = tomllib.loads((HERE / "cases.toml").read_text("utf-8"))
    return [Case(**case) for case in data["case"]]


def pdf(lines: list[Printed]) -> bytes:
    document = pymupdf.open()
    y = 0.0
    for line in lines:
        if line.page > document.page_count:
            page = document.new_page()
            y = 60.0
        page.insert_text((60, y), line.text, fontsize=line.size, fontname=line.font)
        y += line.size + 8
    data: bytes = document.tobytes()
    return data


if __name__ == "__main__":
    for name, lines in cvs().items():
        (Path(sys.argv[1]) / f"{name}.pdf").write_bytes(pdf(lines))
