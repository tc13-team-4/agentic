import asyncio
import json
from datetime import date
from typing import Any
from uuid import uuid4

import httpx
import pytest

from assistant.contract import ChatReply, ChatTurn, Context, Message, Role
from assistant.history import NAME, Period, Question, decode, parse, skill, understand
from qwen import Qwen

TODAY = date(2026, 12, 21)
DATA = "0a0d1700-0000-4000-8000-000000000001"
ALGIERS = "0a0d1700-0000-4000-8000-000000000003"
ORAN = "0a0d1700-0000-4000-8000-000000000004"


def campaign(
    id: str, title: str, reference: str, location: str | None, first: str, last: str
) -> dict[str, str | None]:
    return {
        "id": id,
        "title": title,
        "reference": reference,
        "location": location,
        "first_on": first,
        "last_on": last,
    }


PERMITTED = [
    campaign(DATA, "Data Analyst", "DA-2026-06", "Algiers", "2026-05-11", "2026-07-15"),
    campaign(
        ALGIERS, "Account Manager", "AM-2026-06", "Algiers", "2026-05-18", "2026-07-08"
    ),
    campaign(ORAN, "Account Manager", "AM-2025-06", None, "2025-05-12", "2025-07-03"),
]


class Axum:
    """The campaign reads of audit.rs for one granted HR account."""

    def __init__(self) -> None:
        self.campaigns = PERMITTED
        self.requests: list[httpx.Request] = []
        self.status = 200

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        assert request.method == "GET"
        if self.status != 200:
            return httpx.Response(self.status)
        path = request.url.path.removeprefix("/v1/audit/campaigns")
        if path:
            found = [c for c in self.campaigns if c["id"] == path[1:]]
            return httpx.Response(200, json=found[0]) if found else httpx.Response(403)
        query = request.url.params
        words = [w.rstrip("s") for w in query.get("search", "").lower().split()]
        return httpx.Response(
            200,
            json=[
                c
                for c in self.campaigns
                if set(words) <= set(f"{c['title']} {c['location']}".lower().split())
                and str(c["last_on"]) >= query.get("from", "")
                and str(c["first_on"]) <= query.get("to", "9")
            ],
        )


def ask(
    axum: Axum,
    *messages: str,
    choice: str | None = None,
    role: Role = "hr",
    provider: Qwen | None = None,
) -> ChatReply:
    async def go() -> ChatReply:
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(axum), base_url="http://axum"
        ) as api:
            turn = ChatTurn(
                messages=[Message(role="user", content=text) for text in messages],
                choice=choice,
            )
            return await skill.run(turn, Context(role, api, provider))

    return asyncio.run(go())


def shown(reply: ChatReply) -> dict[str, Any]:
    assert not reply.choices
    [block] = reply.blocks
    assert block.kind == NAME
    return block.data


JUNE = Period(6, 6, None)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            "How did the Data Analyst recruitment go in June?",
            Question(("data", "analyst"), JUNE),
        ),
        (
            "Comment s’est déroulé le recrutement de l’analyste de données en juin ?",
            Question(("analyste", "donnees"), JUNE),
        ),
        (
            "Show only the decisions during June 2026 for the Data Analyst",
            Question(("data", "analyst"), Period(6, 6, 2026), "decisions"),
        ),
        (
            "Quelles décisions ont été prises en juin pour l'analyste de données ?",
            Question(("analyste", "donnees"), JUNE, "decisions"),
        ),
        (
            "Every decision of the Data Analyst campaign active in June",
            Question(("data", "analyst"), JUNE),
        ),
        (
            "Que s’est-il passé pour le comptable en août 2025 ?",
            Question(("comptable",), Period(8, 8, 2025)),
        ),
        (
            "Account Manager in Oran, November to January 2026",
            Question(("account", "manager", "oran"), Period(11, 1, 2025, 1)),
        ),
        ("May I see the Data Analyst log?", Question(("data", "analyst"))),
        ("What happened in May?", Question((), Period(5, 5, None))),
        (
            "Data Analyst last month",
            Question(("data", "analyst"), Period(11, 11, 2026)),
        ),
        ("Data Analyst last June", Question(("data", "analyst"), Period(6, 6, 2026))),
        ("Analyste en décembre dernier", Question(("analyste",), Period(12, 12, 2025))),
        ("Data Analyst in 2025", Question(("data", "analyst"), Period(1, 12, 2025))),
    ],
)
def test_questions_are_read_without_the_model(text: str, expected: Question) -> None:
    assert parse(text, TODAY) == expected


def test_months_end_on_their_last_day() -> None:
    assert Period(12, 2, 2023, 1).dates(2023) == (date(2023, 12, 1), date(2024, 2, 29))
    assert Period(12, 12, 2025).dates(2025) == (date(2025, 12, 1), date(2025, 12, 31))


@pytest.mark.parametrize(
    "text",
    [
        "How did the Data Analyst recruitment go in June?",
        "Comment s’est déroulé le recrutement de l’analyste de données en juin ?",
    ],
)
def test_june_finds_the_campaign_and_returns_its_whole_history(text: str) -> None:
    reply = ask(Axum(), text)
    assert shown(reply) == {
        "campaign": DATA,
        "from": "2026-06-01",
        "to": "2026-06-30",
        "view": "campaign",
    }
    [link] = reply.links
    assert link.href == (
        f"/workspace/audit/campaigns/{DATA}?from=2026-06-01&to=2026-06-30&view=campaign"
    )
    # The conversation is sent to the model later, so it holds no campaign.
    assert "Analyst" not in reply.message
    assert ("Voici" in reply.message) == ("juin" in text)


def test_june_decisions_return_only_that_period() -> None:
    reply = ask(Axum(), "Which decisions were made during June for the Data Analyst?")
    assert shown(reply)["view"] == "decisions"
    assert "only the decisions" in reply.message


def test_matches_are_offered_with_year_reference_and_location() -> None:
    axum = Axum()
    reply = ask(axum, "How did the Account Manager recruitment go in June?")
    assert not reply.blocks and not reply.links
    assert [(c.label, c.detail) for c in reply.choices] == [
        (
            "Account Manager",
            (
                "AM-2026-06 · Algiers · Recorded from May 2026 to July 2026 · "
                "Active in June 2026"
            ),
        ),
        (
            "Account Manager",
            (
                "AM-2025-06 · Location not recorded · Recorded from May 2025 to July 2025 "
                "· Active in June 2025"
            ),
        ),
    ]
    assert not any(digit in reply.message for digit in "0123456789")

    picked = ask(axum, "Account Manager in June?", choice=reply.choices[1].value)
    assert shown(picked)["campaign"] == ORAN
    assert shown(picked)["from"] == "2025-06-01"
    one = ask(axum, "How did the Account Manager recruitment go in June 2026?")
    assert shown(one)["campaign"] == ALGIERS


def test_a_follow_up_keeps_the_campaign_and_checks_access_again() -> None:
    axum = Axum()
    first = "How did the Account Manager recruitment go in June?"
    picked = f"Selected option {NAME}:{ORAN}:2025-06-01:2025-06-30:campaign"
    only = shown(ask(axum, first, picked, "Show only the decisions"))
    assert (only["campaign"], only["from"], only["view"]) == (
        ORAN,
        "2025-06-01",
        "decisions",
    )
    july = shown(ask(axum, first, picked, "And in July?"))
    assert (july["campaign"], july["from"], july["view"]) == (
        ORAN,
        "2025-07-01",
        "campaign",
    )
    axum.campaigns = PERMITTED[:2]
    for reply in (
        ask(axum, first, picked, "Show only the decisions"),
        ask(axum, first, choice=picked.removeprefix("Selected option ")),
    ):
        assert "active audit grant" in reply.message
        assert not (reply.blocks or reply.choices or reply.links)


def test_unknown_and_restricted_campaigns_give_the_same_answer() -> None:
    axum = Axum()
    replies = [
        ask(axum, f"How did the {title} recruitment go in June?")
        for title in ("Finance Controller", "Astronaut")
    ]
    assert replies[0] == replies[1]
    assert not replies[0].choices and not replies[0].blocks
    # A named position never falls back to other campaigns.
    assert all(request.url.params.get("search") for request in axum.requests)


def test_a_question_without_position_or_period_asks_for_both() -> None:
    axum = Axum()
    reply = ask(axum, "How did it go?")
    assert reply.message.startswith("Which position")
    assert not axum.requests


def test_only_hr_reaches_the_log_and_denials_reveal_nothing() -> None:
    axum = Axum()
    text = "How did the Data Analyst recruitment go in June?"
    assert "audit grant" in ask(axum, text, role="recruiter").message
    assert not axum.requests
    axum.status = 403
    denied = ask(axum, text)
    assert "audit grant" in denied.message
    assert not (denied.blocks or denied.choices or denied.links)
    axum.status = 503
    with pytest.raises(httpx.HTTPStatusError):
        ask(axum, text)


@pytest.mark.parametrize(
    "value",
    [
        "change:1",
        NAME,
        f"{NAME}:{DATA}/../filters:-:-:campaign",
        f"{NAME}:{DATA}:2026-06-01:-:campaign",
        f"{NAME}:{DATA}:2026-06-02:2026-06-30:campaign",
        f"{NAME}:{DATA}:2026-06-30:2026-06-01:campaign",
        f"{NAME}:{DATA}:-:-:decisions",
        f"{NAME}:{DATA}:-:-:all",
    ],
)
def test_a_forged_choice_is_ignored(value: str) -> None:
    axum = Axum()
    assert decode(value) is None
    assert ask(axum, "hello", choice=value).message.startswith("Which position")
    assert not axum.requests


def test_a_choice_for_another_campaign_is_authorized_again() -> None:
    reply = ask(Axum(), "x", choice=f"{NAME}:{uuid4()}:-:-:campaign")
    assert "audit grant" in reply.message and not reply.blocks


def model(monkeypatch: pytest.MonkeyPatch, answer: object) -> list[str]:
    sent: list[str] = []

    async def gateway(
        self: httpx.AsyncHTTPTransport, request: httpx.Request
    ) -> httpx.Response:
        sent.append(request.content.decode())
        if isinstance(answer, int):
            return httpx.Response(answer)
        content = json.dumps(answer)
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}}]}
        )

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", gateway)
    return sent


def test_the_model_reads_only_the_question(monkeypatch: pytest.MonkeyPatch) -> None:
    sent = model(
        monkeypatch,
        {"position": "Data Analyst", "month": 6, "year": None, "view": "decisions"},
    )
    axum = Axum()
    text = "Rani hab nchouf wach sra f jwan m3a l'data analyste"
    reply = ask(axum, text, provider=Qwen.from_env())
    assert shown(reply) == {
        "campaign": DATA,
        "from": "2026-06-01",
        "to": "2026-06-30",
        "view": "decisions",
    }
    [body] = sent
    [message] = json.loads(body)["messages"][1:]
    assert json.loads(message["content"]) == [text]
    for fact in (DATA, "DA-2026-06", "Account Manager", "Algiers"):
        assert fact not in body


@pytest.mark.parametrize(
    "answer", [503, {"position": "x"}, {"campaign": ORAN, "view": "campaign"}]
)
def test_an_unusable_model_answer_falls_back_to_the_question(
    monkeypatch: pytest.MonkeyPatch, answer: object
) -> None:
    model(monkeypatch, answer)
    text = "How did the Data Analyst recruitment go in June?"
    assert shown(ask(Axum(), text, provider=Qwen.from_env()))["campaign"] == DATA


def test_the_model_cannot_replace_a_position_that_matches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    model(
        monkeypatch,
        {"position": "Account Manager", "month": 7, "year": 2025, "view": "campaign"},
    )
    text = "How did the Data Analyst recruitment go in June?"
    reply = shown(ask(Axum(), text, provider=Qwen.from_env()))
    assert (reply["campaign"], reply["from"]) == (DATA, "2026-06-01")


def test_the_fallback_pattern_stays_narrow() -> None:
    for text in (
        "How did the Data Analyst recruitment go in June?",
        "Comment s’est déroulé le recrutement en juin ?",
        "Quelles décisions en juin ?",
    ):
        assert skill.pattern.search(text)
    for text in ("What is the status of my request?", "Change the job title"):
        assert not skill.pattern.search(text)


def test_a_named_position_replaces_the_previous_one() -> None:
    messages = ["Data Analyst in June", "And the Account Manager?"]
    assert understand(messages, TODAY) == Question(("account", "manager"))
