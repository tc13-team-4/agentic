"""Find where each job, course or project starts inside a CV section.

Two terms count as used together only inside one entry, so a wrong merge would
invent evidence while a wrong split only leaves a claim unconfirmed. Every
unclear case therefore splits.
"""

import re
from collections import Counter

from evidence.lines import Line
from evidence.text import fold

# The most title lines a CV puts above the dates of an entry.
TITLE_LINES = 3
DATED_WORDS = 14

YEAR = r"(?:19|20)\d\d"
POINT = rf"(?:[a-z]{{3,9}}\.? )?(?:\d{{1,2}}[/.-]){{0,2}}{YEAR}"
NOW = r"present|now|today|current|aujourd.?hui|ce jour|en cours"
DATED = re.compile(
    rf"{YEAR}\s*(?:[-–—/]|to|a|au|until)\s*(?:{POINT}|\d\d\b|{NOW})"
    r"|\b\d{1,2}/\d\d\s*[-–—]\s*(?:\d{1,2}/\d\d\b|" + NOW + r")"
    rf"|\b(?:since|depuis) {POINT}"
    rf"|^\W*{POINT}\b|\b{POINT}\W*$"
)


def dated(line: Line) -> bool:
    text = fold(line.text)
    return len(text.split()) <= DATED_WORDS and bool(DATED.search(text))


def style(line: Line) -> tuple[bool, int]:
    return line.bold, round(line.size)


def starts(lines: list[Line], jobs: bool) -> set[int]:
    """Indexes of the lines that open an entry, for the lines of one section.

    Jobs run over several plain lines. Courses and projects are often one line
    each, so there a new line of the first one's kind opens another.
    """
    weight: Counter[tuple[bool, int]] = Counter()
    for line in lines:
        weight[style(line)] += len(line.text)
    body_bold, body_size = weight.most_common(1)[0][0]
    titles = {
        i
        for i, line in enumerate(lines)
        if not line.bullet and (line.bold > body_bold or round(line.size) > body_size)
    }
    dates = [i for i, line in enumerate(lines) if dated(line)]
    items = {
        i for i, line in enumerate(lines) if line.bullet or not line.text[0].islower()
    }
    if dates and dates[0] <= TITLE_LINES:
        heads = by_dates(lines, dates)
    elif 0 in titles:
        heads = {0: 0}
    else:
        return items | {0}
    found = set(heads)
    in_heads = {i for first, date in heads.items() for i in range(first, date + 1)}
    if not jobs:
        if 0 not in titles:
            titles = {i for i in items if lines[i].bullet == lines[0].bullet}
        return found | (titles - in_heads)
    # A title that follows body text opens a job even without dates.
    seen_body = False
    for i in range(len(lines)):
        if i in found:
            seen_body = False
        elif i in titles and seen_body:
            found.add(i)
            seen_body = False
        elif i not in titles and i not in in_heads:
            seen_body = True
    return found


def by_dates(lines: list[Line], dates: list[int]) -> dict[int, int]:
    """The first line of each dated entry and its dated line. Each takes as many
    title lines above its dates as the first entry has."""
    lead = dates[0]
    heads = {0: lead}
    last = lead
    for i in dates[1:]:
        first = i
        while (
            i - first < lead
            and first - 1 > last
            and title_like(lines[first - 1], lines[lead - (i - first) - 1])
        ):
            first -= 1
        heads[first] = i
        last = i
    return heads


def title_like(line: Line, model: Line) -> bool:
    return (
        style(line) == style(model)
        and not line.bullet
        and not line.text[0].islower()
        and line.text[-1] not in ".;,:"
    )
