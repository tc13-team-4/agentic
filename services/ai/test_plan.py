from datetime import datetime, timedelta
from typing import Any

import httpx
import pytest

from assistant.contract import ChatReply, Message, Role
from assistant.requests import ALGIERS
from qwen import GatewayTimeout, Qwen
from test_assistant import A, B, C, Model, ask

TODAY = datetime.now(ALGIERS).date()
FIRST, LAST = TODAY + timedelta(days=5), TODAY + timedelta(days=9)
ASK = "Plan 45 minute interviews for the account manager next week"
FULL = {
    "campaign": "account manager",
    "duration_minutes": 45,
    "duration_words": "45 minute",
    "starts_on": FIRST.isoformat(),
    "ends_on": LAST.isoformat(),
    "period_words": "next week",
}
ROUTE = {"skill": "plan"}


def axum(*campaigns: tuple[str, str], calls: list[str] | None = None) -> Any:
    """A schedule in which each campaign has one skill of one applicant to plan."""

    def respond(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(f"{request.method} {request.url.path}")
        return httpx.Response(
            200,
            json={
                "unscheduled": [
                    {
                        "campaign": {
                            "id": id,
                            "title": title,
                            "reference": f"REC-{id[:4]}",
                        },
                        "application": {"id": C, "candidate": "Private Name"},
                        "skill": "French",
                    }
                    for id, title in campaigns
                ]
            },
        )

    return respond


def coordinator(
    text: str | list[Message], server: Any, model: Qwen | None, **options: Any
) -> ChatReply:
    role: Role = "coordinator"
    return ask(text, server, model, role, **options)


def test_the_card_holds_only_the_stated_inputs() -> None:
    calls: list[str] = []
    server = axum((A, "Account Manager"), (B, "Data Analyst"), calls=calls)
    model = Model(ROUTE, FULL)
    reply = coordinator(ASK, server, model)
    [block] = reply.blocks
    assert block.kind == "interview_plan"
    assert block.data == {
        "campaign": A,
        "title": "Account Manager",
        "duration_minutes": 45,
        "starts_on": FIRST.isoformat(),
        "ends_on": LAST.isoformat(),
    }
    assert "until you confirm" in reply.message
    # Nothing is written, and no applicant reaches the model.
    assert calls == ["GET /v1/interviews/schedule"]
    assert "Private Name" not in "".join(model.seen)


def test_every_missing_detail_is_asked_in_one_message_then_completed() -> None:
    server = axum((A, "Account Manager"), (B, "Account Manager"))
    first = Message(role="user", content="Organise the account manager interviews")
    # The model made up a duration and a period that nobody wrote.
    model = Model(ROUTE, {**FULL, "duration_words": None})
    reply = coordinator([first], server, model)
    assert not reply.blocks
    for detail in ("which campaign", "how long each interview", "first and last day"):
        assert detail in reply.message
    assert [c.value for c in reply.choices] == [f"plan:{A}", f"plan:{B}"]
    assert len({c.detail for c in reply.choices}) == 2

    history = [
        first,
        Message(role="assistant", content=reply.message),
        Message(role="user", content=f"Selected option plan:{B}"),
        Message(role="assistant", content="To plan the interviews I still need…"),
        Message(role="user", content="45 minutes, next week"),
    ]
    model = Model(ROUTE, FULL)
    reply = coordinator(history, server, model)
    assert reply.blocks[0].data["campaign"] == B
    assert "Selected option" not in model.seen[1]


@pytest.mark.parametrize(
    ("change", "question"),
    [
        ({"duration_minutes": 5}, "from 15 to 240"),
        ({"starts_on": (TODAY - timedelta(days=1)).isoformat()}, "today or later"),
        ({"ends_on": (FIRST - timedelta(days=1)).isoformat()}, "not before the first"),
        ({"ends_on": (FIRST + timedelta(days=31)).isoformat()}, "31 days or fewer"),
        ({"period_words": "in May"}, "first and last day"),
    ],
)
def test_impossible_or_invented_values_become_questions(
    change: dict[str, Any], question: str
) -> None:
    model = Model(ROUTE, {**FULL, **change})
    reply = coordinator(ASK, axum((A, "Account Manager")), model)
    assert question in reply.message
    assert not reply.blocks


def test_an_unknown_campaign_is_never_replaced_by_the_only_one() -> None:
    model = Model(ROUTE, {**FULL, "campaign": "finance controller"})
    text = "Plan 45 minute interviews for the finance controller next week"
    reply = coordinator(text, axum((A, "Account Manager")), model)
    assert "No campaign with that name" in reply.message
    assert not reply.blocks
    forged = coordinator(
        "x", axum((A, "Account Manager")), Model(FULL), choice="plan:x"
    )
    assert not forged.blocks


def test_a_confirmed_plan_is_not_proposed_again() -> None:
    history = [
        Message(role="user", content=ASK),
        Message(role="assistant", content="This is a plan. Interviews confirmed."),
        Message(role="user", content="Now plan the data analyst"),
    ]
    model = Model(ROUTE, {"campaign": "data analyst"})
    reply = coordinator(history, axum((B, "Data Analyst")), model)
    assert "45 minute" not in model.seen[1]
    assert "how long each interview" in reply.message


@pytest.mark.parametrize("model", [None, Model(GatewayTimeout(), GatewayTimeout())])
def test_without_the_model_the_schedule_form_takes_over(model: Qwen | None) -> None:
    reply = coordinator(ASK, axum((A, "Account Manager")), model)
    assert "Nothing was planned" in reply.message
    assert [link.href for link in reply.links] == ["/workspace"]


def test_nothing_to_plan_and_other_roles() -> None:
    reply = coordinator(ASK, axum(), None)
    assert "No forwarded applicant" in reply.message
    for role in ("manager", "hr", "recruiter"):
        calls: list[str] = []
        ask(ASK, axum(calls=calls), None, role, f"plan:{A}")
        assert calls == []
