"""Text lines of a PDF with their place and appearance."""

import re
from dataclasses import dataclass
from typing import Any

BULLET = re.compile(r"^[•●▪▫◦‣∙·*➢➤►✓✔\uf0b7\uf0a7–—-](?:\s|$)")
BOLD = 16


@dataclass
class Line:
    page: int
    text: str
    box: tuple[float, float, float, float]
    size: float
    width: float
    height: float
    bold: bool = False
    bullet: bool = False


def lines_of(document: Any) -> list[Line]:
    found = []
    for number in range(document.page_count):
        page = document[number]
        width, height = float(page.rect.width), float(page.rect.height)
        # Some PDFs draw the bullet as a line of its own beside the text.
        bullet_at: float | None = None
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                spans = [s for s in line.get("spans", []) if s["text"].strip()]
                text = " ".join("".join(s["text"] for s in line["spans"]).split())
                top = float(line["bbox"][1])
                if not any(map(str.isalnum, text)):
                    bullet_at = top if BULLET.match(text) else None
                    continue
                size = max((float(s["size"]) for s in spans), default=0.0)
                x0, y0, x1, y1 = (round(float(v), 1) for v in line["bbox"])
                beside = bullet_at is not None and abs(top - bullet_at) < size
                found.append(
                    Line(
                        page=number + 1,
                        text=text,
                        box=(x0, y0, x1, y1),
                        size=size,
                        width=width,
                        height=height,
                        bold=all(int(s["flags"]) & BOLD for s in spans),
                        bullet=beside or bool(BULLET.match(text)),
                    )
                )
                bullet_at = None
    return found
