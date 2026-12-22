"""Synthetic questions with simulated Axum and gateway replies."""

import json
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from evidence import route
from main import app

CAMPAIGN = uuid4()
QUESTION = "Who has professional Python work in banking?"
SUGGESTION = {
    "keywords": ["Python", "banking"],
    "kinds": ["experience"],
    "together": True,
    "status": None,
}


def axum(monkeypatch: pytest.MonkeyPatch, status: int = 200) -> list[dict[str, Any]]:
    """Echoes whether a suggestion arrived, so the reply shows which reading won."""
    monkeypatch.setenv("DOXA_ASSISTANT_TOKEN", "service")
    received: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/v1/campaigns/{CAMPAIGN}/evidence/filters"
        assert request.headers["authorization"] == "Bearer user"
        body = json.loads(request.content)
        received.append(body)
        return httpx.Response(status, json={"from_model": "suggested" in body})

    monkeypatch.setattr(
        route,
        "api_client",
        lambda token: httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            base_url="http://axum",
            headers={"Authorization": token},
        ),
    )
    return received


def gateway(monkeypatch: pytest.MonkeyPatch, content: str | None) -> list[str]:
    sent: list[str] = []

    async def handle(
        self: httpx.AsyncHTTPTransport, request: httpx.Request
    ) -> httpx.Response:
        sent.append(request.content.decode())
        if content is None:
            return httpx.Response(503)
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}}]}
        )

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", handle)
    return sent


def ask(service: str = "service") -> Any:
    return TestClient(app).post(
        "/evidence/filters",
        headers={"X-Doxa-Service": service, "Authorization": "Bearer user"},
        json={"campaign": str(CAMPAIGN), "question": QUESTION},
    )


def test_axum_checks_the_suggestion_and_the_model_sees_the_question_only(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    received = axum(monkeypatch)
    sent = gateway(monkeypatch, json.dumps(SUGGESTION))
    assert ask().json() == {"from_model": True}
    assert received == [
        {"question": QUESTION},
        {"question": QUESTION, "suggested": SUGGESTION},
    ]
    [request] = sent
    assert QUESTION in request and str(CAMPAIGN) not in request


@pytest.mark.parametrize("content", [None, "not json", '{"keywords": ["x"]}'])
def test_the_stated_filters_stand_when_the_model_fails(
    monkeypatch: pytest.MonkeyPatch, content: str | None
) -> None:
    axum(monkeypatch)
    gateway(monkeypatch, content)
    assert ask().json() == {"from_model": False}


def test_nothing_is_sent_when_the_model_is_switched_off(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    axum(monkeypatch)
    sent = gateway(monkeypatch, json.dumps(SUGGESTION))
    monkeypatch.setenv("DOXA_EVIDENCE_SUMMARY", "off")
    assert ask().json() == {"from_model": False} and not sent


@pytest.mark.parametrize("status", [403, 404])
def test_a_denied_user_never_reaches_the_model(
    monkeypatch: pytest.MonkeyPatch, status: int
) -> None:
    axum(monkeypatch, status)
    sent = gateway(monkeypatch, json.dumps(SUGGESTION))
    assert ask().status_code == status and not sent


def test_the_service_token_is_required(monkeypatch: pytest.MonkeyPatch) -> None:
    received = axum(monkeypatch)
    assert ask(service="other").status_code == 403 and not received
