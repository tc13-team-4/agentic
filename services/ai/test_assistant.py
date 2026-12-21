import asyncio
import copy
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from assistant import change, route
from assistant.contract import ChatReply, ChatTurn, Context, Message, Role
from assistant.orchestrator import answer, build
from assistant.registry import SKILLS
from main import app
from qwen import GatewayTimeout, Qwen, validate_json

A = "11111111-1111-4111-8111-111111111111"
B = "22222222-2222-4222-8222-222222222222"
C = "33333333-3333-4333-8333-333333333333"
CONTENT: dict[str, Any] = {
    "jobTitle": "Account Manager",
    "department": "Sales",
    "justification": "Two new contracts.",
    "targetDate": "2099-04-01",
    "vacancies": [{"location": "Oran", "count": "2"}],
    "responsibilities": ["Manage renewals."],
    "essential": ["French", "English"],
    "preferred": [],
    "trainable": ["CRM"],
    "criteria": [
        {
            "skill": "English",
            "criterion": "Explain a contract",
            "method": "Role-play",
            "anchors": ["1", "2", "3", "4", "5"],
        }
    ],
}


def row(id: str, title: str, submitted: bool = False, minute: int = 0) -> Any:
    at = f"2026-12-20T10:{minute:02}:00Z"
    sent = {"revision": 1, "submitted_by": "Nassim", "submitted_at": at}
    return {
        "id": id,
        "status": "submitted" if submitted else "draft",
        "job_title": title,
        "department": "Sales",
        "updated_at": at,
        "submission": sent if submitted else None,
    }


@dataclass
class Axum:
    rows: list[Any]
    calls: list[tuple[str, str]] = field(default_factory=list)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path))
        id = request.url.path.removeprefix("/v1/staffing-requests").strip("/")
        if not id:
            return httpx.Response(200, json=self.rows)
        for item in self.rows:
            if item["id"] == id:
                content = {**CONTENT, "jobTitle": item["job_title"]}
                record = {**item, "version": 3, "content": content}
                return httpx.Response(200, json=record)
        return httpx.Response(404)


class Model(Qwen):
    """Replies with raw text, so the same validation runs as in production."""

    def __init__(self, *replies: Any) -> None:
        object.__setattr__(self, "replies", list(replies))
        object.__setattr__(self, "seen", [])

    replies: list[Any]
    seen: list[str]

    async def structured[T: BaseModel](
        self, messages: list[dict[str, str]], schema: type[T], **_: Any
    ) -> T:
        self.seen.append(messages[-1]["content"])
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return validate_json(json.dumps(reply), schema)


def ask(
    text: str | list[Message],
    axum: Callable[[httpx.Request], httpx.Response],
    model: Qwen | None = None,
    role: Role = "manager",
    choice: str | None = None,
) -> ChatReply:
    messages = [Message(role="user", content=text)] if isinstance(text, str) else text

    async def run() -> ChatReply:
        transport = httpx.MockTransport(axum)
        async with httpx.AsyncClient(transport=transport, base_url="http://axum") as c:
            turn = ChatTurn(messages=messages, choice=choice)
            return await answer(build(SKILLS), turn, Context(role, c, model))

    return asyncio.run(run())


def edits(*items: dict[str, Any], request: str | None = None) -> dict[str, Any]:
    return {"request": request, "edits": list(items), "form_only": False}


DATE = {"action": "set", "field": "targetDate", "value": "2099-05-02"}


def test_status_links_to_the_request_without_the_model() -> None:
    axum = Axum([row(A, "Account Manager", True), row(B, "Data Analyst")])
    reply = ask("What is the status of the account managers request?", axum)
    assert "status “Submitted”" in reply.message
    assert "20 Dec 2026, 11:00" in reply.message
    assert [link.href for link in reply.links] == [f"/workspace?request={A}"]
    reply = ask("Où en est ma demande de data analyst ?", axum)
    assert "is a draft" in reply.message
    assert {method for method, _ in axum.calls} == {"GET"}


def test_a_status_added_later_is_reported_and_not_editable() -> None:
    axum = Axum([{**row(A, "Account Manager", True), "status": "approved"}])
    reply = ask("Status of Account Manager", axum)
    assert "status “Approved”" in reply.message
    model = Model({"skill": "change"}, edits(DATE, request="Account Manager"))
    axum.rows.append(row(B, "Data Analyst"))
    reply = ask("Change the Account Manager date", axum, model)
    assert "no longer a draft" in reply.message
    assert not reply.blocks


def test_a_question_from_hr_sends_the_manager_to_the_form() -> None:
    axum = Axum([{**row(A, "Account Manager", True), "status": "clarification"}])
    reply = ask("Status of Account Manager", axum)
    assert "status “Clarification requested”" in reply.message
    assert "needs to reply" in reply.message
    axum.rows.append(row(B, "Data Analyst"))
    model = Model({"skill": "change"}, edits(DATE, request="Account Manager"))
    reply = ask("Change the Account Manager date", axum, model)
    assert "Open it to edit and reply" in reply.message
    assert [link.href for link in reply.links] == [f"/workspace?request={A}"]
    assert not reply.blocks


def test_only_hr_history_questions_reach_the_audit_skill() -> None:
    question = "How did the Data Analyst recruitment go in June?"
    paths: list[str] = []

    def axum(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        return httpx.Response(200, json=[])

    ask(question, axum, role="hr")
    assert paths and set(paths) == {"/v1/audit/campaigns"}
    paths.clear()
    ask(question, axum)
    assert "/v1/audit/campaigns" not in paths


def test_general_status_lists_permitted_requests_and_never_a_hidden_one() -> None:
    axum = Axum([row(A, "Account Manager", True), row(B, "Data Analyst")])
    reply = ask("status of the Finance Controller request", axum)
    assert "2 staffing requests: 1 draft, 1 submitted" in reply.message
    assert len(reply.links) == 2
    assert "Finance" not in reply.model_dump_json()
    reply = ask("status?", axum, choice=f"status:{C}")
    assert reply.message == "That request is not available to your account."


def test_duplicate_names_offer_only_own_requests_told_apart() -> None:
    rows = [
        row(A, "Account Manager"),
        row(B, "Account Manager"),
        row(C, "Account Manager", minute=5),
    ]
    reply = ask("Status of account manager", Axum(rows))
    assert [c.value for c in reply.choices] == [f"status:{i}" for i in (A, B, C)]
    assert len({c.detail for c in reply.choices}) == 3
    reply = ask("Status", Axum(rows), choice=reply.choices[1].value)
    assert reply.links[0].href.endswith(B)


def test_change_card_holds_the_exact_content_and_version() -> None:
    axum = Axum([row(A, "Account Manager"), row(B, "Data Analyst")])
    model = Model(
        {"skill": "change"},
        edits(
            DATE,
            {"action": "add", "field": "essential", "value": "crm"},
            {"action": "remove", "field": "essential", "value": "English"},
            {
                "action": "set",
                "field": "vacancies",
                "location": "Tlemcen",
                "count": 1,
            },
            request="account manager",
        ),
    )
    reply = ask("Change the account manager draft…", axum, model)
    [block] = reply.blocks
    before = copy.deepcopy(CONTENT)
    after = {
        **before,
        "targetDate": "2099-05-02",
        "vacancies": [*before["vacancies"], {"location": "Tlemcen", "count": "1"}],
        "essential": ["French", "crm"],
        "trainable": [],
    }
    assert block.kind == "staffing_change"
    assert block.data["id"] == A
    assert block.data["version"] == 3
    assert block.data["before"] == before
    assert block.data["after"] == after
    assert "criterion for English" in str(block.data["notes"])
    # A preview writes nothing, and the draft's content never reaches the model.
    assert {method for method, _ in axum.calls} == {"GET"}
    assert "Two new contracts" not in "".join(model.seen)


def test_missing_details_are_asked_together_then_completed() -> None:
    axum = Axum([row(A, "Account Manager"), row(B, "Account Manager", minute=4)])
    unclear = edits(
        {**DATE, "value": None},
        {"action": "set", "field": "vacancies", "location": "Oran"},
        request="Account Manager",
    )
    first = Message(role="user", content="New date and Oran count for Account Manager")
    reply = ask([first], axum, Model({"skill": "change"}, unclear))
    for detail in ("which draft", "exact target date", "how many vacancies in Oran"):
        assert detail in reply.message
    assert [c.value for c in reply.choices] == [f"change:{A}", f"change:{B}"]

    picked = Message(role="user", content=f"Selected option change:{B}")
    history = [first, Message(role="assistant", content=reply.message), picked]
    reply = ask(history, axum, Model(unclear), choice=f"change:{B}")
    assert "which draft" not in reply.message
    assert not reply.choices

    # The selection still counts once the values arrive in a later message.
    history += [
        Message(role="assistant", content=reply.message),
        Message(role="user", content="2 May 2099 and 3 people"),
    ]
    complete = edits(
        DATE,
        {"action": "set", "field": "vacancies", "location": "Oran", "count": 3},
        request="Account Manager",
    )
    model = Model({"skill": "change"}, complete)
    reply = ask(history, axum, model)
    assert reply.blocks[0].data["id"] == B
    assert "Selected option" not in model.seen[1]


def test_a_newer_name_overrides_an_earlier_selection() -> None:
    axum = Axum([row(A, "Account Manager"), row(B, "Data Analyst")])
    history = [
        Message(role="user", content=f"Selected option change:{A}"),
        Message(role="assistant", content="Review this change. Change saved."),
        Message(role="user", content="Now set the data analyst date to 2 May 2099"),
    ]
    model = Model({"skill": "change"}, edits(DATE, request="data analyst"))
    assert ask(history, axum, model).blocks[0].data["id"] == B


def test_settled_requests_are_not_proposed_again() -> None:
    history = [
        Message(role="user", content="Set the department to Finance"),
        Message(role="assistant", content="Review this change. Preview dismissed."),
        Message(role="user", content="Set the date to 2 May 2099"),
    ]
    model = Model({"skill": "change"}, edits(DATE))
    ask(history, Axum([row(A, "Account Manager")]), model)
    assert "Finance" not in model.seen[1]


def test_changes_refuse_submitted_unknown_and_other_peoples_requests() -> None:
    axum = Axum([row(A, "Account Manager", True), row(B, "Data Analyst")])
    model = Model({"skill": "change"}, edits(DATE, request="Account Manager"))
    reply = ask("Change the Account Manager date", axum, model)
    assert "no longer a draft" in reply.message
    assert not reply.blocks
    reply = ask("x", axum, Model(edits(DATE)), choice=f"change:{C}")
    assert not reply.blocks
    assert [c.value for c in reply.choices] == [f"change:{B}"]
    # HR has no such skill, even if the browser or the model names it.
    reply = ask("x", axum, None, "hr", f"change:{B}")
    assert "can’t do that" in reply.message
    reply = ask("change the date", axum, Model({"skill": "change"}), "hr")
    assert not reply.blocks


@pytest.mark.parametrize("model", [None, Model(GatewayTimeout(), GatewayTimeout())])
def test_without_the_model_edits_point_to_the_form(model: Qwen | None) -> None:
    axum = Axum([row(A, "Account Manager"), row(B, "Data Analyst")])
    reply = ask("Change the date of the data analyst request", axum, model)
    assert "Nothing was changed" in reply.message
    assert [link.href for link in reply.links] == [f"/workspace?request={B}"]
    assert not reply.blocks


@pytest.mark.parametrize(
    ("edit", "problem"),
    [
        ({**DATE, "value": "2020-01-01"}, "today or later"),
        ({**DATE, "value": "next month"}, "exact target date"),
        ({"action": "set", "field": "jobTitle"}, "new job title"),
        (
            {"action": "remove", "field": "essential", "value": "SQL"},
            "“SQL” is not one",
        ),
        (
            {
                "action": "set",
                "field": "vacancies",
                "location": "Oran",
                "count": 0,
            },
            "from 1 to 999,999",
        ),
        (
            {"action": "remove", "field": "vacancies", "location": "Blida"},
            "“Blida” is not listed",
        ),
    ],
)
def test_impossible_values_become_questions(edit: dict[str, Any], problem: str) -> None:
    parsed = change.Edit.model_validate(edit)
    _, problems = change.apply(CONTENT, [parsed], date(2026, 12, 21))
    assert len(problems) == 1
    assert problem in problems[0]


def test_removing_a_skill_finds_its_category_and_lists_can_be_replaced() -> None:
    steps = [
        {"action": "remove", "field": "essential", "value": "CRM"},
        {"action": "set", "field": "essential", "value": "SQL"},
        {"action": "set", "field": "essential", "value": "Arabic"},
    ]
    parsed = [change.Edit.model_validate(step) for step in steps]
    after, problems = change.apply(CONTENT, parsed, date(2026, 12, 21))
    assert (after["trainable"], after["essential"]) == ([], ["SQL", "Arabic"])
    assert not problems


def test_the_route_needs_the_service_token_and_takes_the_role_from_axum(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("QWEN_API_KEY")
    status = 200
    seen: list[str] = []

    def axum(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers["authorization"])
        if request.url.path == "/v1/me":
            return httpx.Response(status, json={"id": A, "role": "recruiter"})
        return httpx.Response(200, json=[row(A, "Account Manager")])

    monkeypatch.setattr(
        route,
        "api_client",
        lambda authorization: httpx.AsyncClient(
            transport=httpx.MockTransport(axum),
            base_url="http://axum",
            headers={"Authorization": authorization},
        ),
    )
    client = TestClient(app)
    body = {"messages": [{"role": "user", "content": "status"}]}
    headers = {"Authorization": "Bearer user", "X-Doxa-Service": "private"}
    assert client.post("/assistant/chat", json=body, headers=headers).status_code == 403
    monkeypatch.setenv("DOXA_ASSISTANT_TOKEN", "private")
    assert client.post("/assistant/chat", json=body).status_code == 403
    assert not seen
    reply = client.post("/assistant/chat", json=body, headers=headers)
    assert "no actions for your role" in reply.json()["message"]
    assert set(seen) == {"Bearer user"}
    forged = {**body, "role": "manager"}
    assert (
        client.post("/assistant/chat", json=forged, headers=headers).status_code == 422
    )
    for status, expected in ((401, 401), (403, 403), (503, 503)):
        got = client.post("/assistant/chat", json=body, headers=headers)
        assert got.status_code == expected


def test_an_answer_after_a_selection_stays_with_its_skill() -> None:
    history = [
        Message(role="user", content="Je veux changer la date"),
        Message(role="user", content=f"Selected option change:{A}"),
        Message(role="user", content="Le 2 mai 2099"),
    ]
    model = Model({"skill": "none"}, edits(DATE))
    axum = Axum([row(A, "Account Manager"), row(B, "Data Analyst")])
    assert ask(history, axum, model).blocks[0].data["id"] == A
    reply = ask("Order lunch", axum, Model({"skill": "none"}))
    assert "can’t do that" in reply.message
