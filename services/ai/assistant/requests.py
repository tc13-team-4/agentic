"""Staffing requests as Axum returns them, and how users refer to one in text."""

import re
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Protocol

from pydantic import BaseModel, TypeAdapter

from assistant.contract import Choice, Context, Link, Message

SHOWN = 8
FORM = Link(label="New staffing request", href="/workspace?view=new-request")
# Algeria stays on UTC+1 all year.
ALGIERS = timezone(timedelta(hours=1))
MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
]
# The interface adds one of these to the reply once the user has answered a card.
SETTLED = (
    "Change saved.",
    "Added to the form.",
    "Interviews confirmed.",
    "Preview dismissed.",
)
# Words that name no request in particular.
COMMON = {
    *("a", "an", "the", "my", "our", "your", "for", "of", "in", "on", "to", "and"),
    *("is", "it", "request", "requests", "staffing", "draft", "drafts", "status"),
    *("le", "la", "les", "l", "d", "un", "une", "mon", "ma", "mes", "notre", "du"),
    *("de", "des", "pour", "et", "en", "est", "demande", "demandes", "brouillon"),
    *("brouillons", "statut"),
}


class Submission(BaseModel):
    revision: int
    submitted_by: str
    submitted_at: datetime


class Summary(BaseModel):
    id: str
    # Axum owns the list of statuses, so an unfamiliar one is shown as it is.
    status: str
    job_title: str
    department: str
    updated_at: datetime
    submission: Submission | None

    @property
    def title(self) -> str:
        """Short enough for a message that may list several requests."""
        title = " ".join(self.job_title.split()) or "Untitled request"
        return title if len(title) <= 80 else title[:79] + "…"

    @property
    def state(self) -> str:
        return {"clarification": "Clarification requested"}.get(
            self.status, self.status.capitalize()
        )

    @property
    def link(self) -> Link:
        return Link(label=f"Open {self.title}", href=f"/workspace?request={self.id}")

    @property
    def detail(self) -> str:
        department = self.department.strip()[:80]
        if self.submission:
            sent = self.submission
            state = f"{self.state} · Sent by {sent.submitted_by} on "
            state += when(sent.submitted_at)
        else:
            state = f"{self.state} saved {when(self.updated_at)}"
        return f"{department} · {state}" if department else state


def when(value: datetime) -> str:
    local = value.astimezone(ALGIERS)
    return f"{local.day} {MONTHS[local.month - 1]} {local.year}, {local:%H:%M}"


async def list_requests(context: Context) -> list[Summary]:
    """Newest first. Axum returns only what this user may see."""
    response = await context.api.get("/v1/staffing-requests")
    response.raise_for_status()
    return TypeAdapter(list[Summary]).validate_json(response.content)


def pending(messages: list[Message], ends: tuple[str, ...] = SETTLED) -> list[Message]:
    """Drops what came before the last card the user answered with one of `ends`."""
    for index in range(len(messages) - 1, -1, -1):
        message = messages[index]
        if message.role == "assistant" and any(s in message.content for s in ends):
            return messages[index + 1 :]
    return messages


def words(text: str) -> set[str]:
    plain = unicodedata.normalize("NFD", text.lower())
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    found = set(re.findall(r"\w+", plain)) - COMMON
    return {w[:-1] if len(w) > 3 and w.endswith("s") else w for w in found}


class Titled(Protocol):
    job_title: str


def named[T: Titled](text: str, requests: list[T]) -> list[T]:
    """The requests whose titles fit the text best. More than one means ask."""
    said = words(text)
    scored = []
    for request in requests:
        title = words(request.job_title)
        shared = len(title & said)
        if shared * 2 >= len(title) and shared:
            scored.append(((shared, shared - len(title)), request))
    best = max((score for score, _ in scored), default=None)
    return [request for score, request in scored if score == best]


def choices(skill: str, requests: list[Summary]) -> list[Choice]:
    shown = requests[:SHOWN]
    labels = [(r.title, r.detail) for r in shown]
    return [
        Choice(
            label=r.title,
            detail=r.detail
            + (f" · ID {r.id[:8]}" if labels.count((r.title, r.detail)) > 1 else ""),
            value=f"{skill}:{r.id}",
        )
        for r in shown
    ]
