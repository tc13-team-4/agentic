"""Synthetic passages and simulated Axum and gateway replies. Embedder: hash-1."""

import json
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from evidence import route
from main import app

CAMPAIGN = uuid4()
CITATIONS = [
    {
        "id": str(uuid4()),
        "application_id": str(uuid4()),
        "document_id": str(uuid4()),
        "source_id": "CV-9001",
        "page": 1,
        "section": "experience",
        "text": "Built Power BI dashboards for telecom reporting.",
        "keywords": ["power bi"],
        "semantic": True,
        "boxes": [[1, 2, 3, 4]],
        "page_width": 595,
        "page_height": 842,
    },
    {
        "id": str(uuid4()),
        "application_id": str(uuid4()),
        "document_id": str(uuid4()),
        "source_id": "CV-9001",
        "page": 1,
        "section": "projects",
        "text": "E-banking survey during a hackathon.",
        "keywords": ["banking"],
        "semantic": False,
        "boxes": [[1, 2, 3, 4]],
        "page_width": 595,
        "page_height": 842,
    },
]
RESULTS = {"keywords": ["power bi", "banking"], "citations": CITATIONS}


@pytest.fixture
def axum(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    monkeypatch.setenv("DOXA_ASSISTANT_TOKEN", "service")
    monkeypatch.setenv("DOXA_EMBEDDER", "hash-1")
    route.embedder.cache_clear()
    received: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/v1/campaigns/{CAMPAIGN}/evidence"
        assert request.headers["authorization"] == "Bearer user"
        received.append(json.loads(request.content))
        return httpx.Response(200, json=RESULTS)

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


def gateway(monkeypatch: pytest.MonkeyPatch, answer: object) -> list[str]:
    sent: list[str] = []

    async def handle(
        self: httpx.AsyncHTTPTransport, request: httpx.Request
    ) -> httpx.Response:
        sent.append(request.content.decode())
        if isinstance(answer, int):
            return httpx.Response(answer)
        content = json.dumps(answer)
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}}]}
        )

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", handle)
    return sent


def search(**body: object) -> Any:
    return TestClient(app).post(
        "/evidence/search",
        headers={"X-Doxa-Service": "service", "Authorization": "Bearer user"},
        json={"campaign": str(CAMPAIGN), "question": "Power BI and banking?", **body},
    )


def test_the_service_token_is_required(axum: list[dict[str, Any]]) -> None:
    response = TestClient(app).post(
        "/evidence/search",
        headers={"Authorization": "Bearer user"},
        json={"campaign": str(CAMPAIGN), "question": "x"},
    )
    assert response.status_code == 403 and not axum


def test_only_the_cited_excerpts_reach_the_model(
    axum: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    answer = {
        "points": [
            {"text": "Power BI at work.", "excerpts": ["E1"], "support": "direct"},
            {"text": "Combined?", "excerpts": ["E1", "E2"], "support": "unconfirmed"},
            {"text": "Invented.", "excerpts": ["E9"], "support": "direct"},
        ]
    }
    sent = gateway(monkeypatch, answer)
    reply = search(keywords=["Power BI"]).json()
    [body] = axum
    assert body["keywords"] == ["Power BI"]
    assert body["semantic"]["embedder"] == "hash-1"
    assert len(body["semantic"]["vector"]) == 1024
    assert reply["semantic"] == "ready" and reply["summary_status"] == "ready"
    assert reply["summary"] == [
        {
            "text": "Power BI at work.",
            "citations": [CITATIONS[0]["id"]],
            "support": "direct",
        },
        {
            "text": "Combined?",
            "citations": [CITATIONS[0]["id"], CITATIONS[1]["id"]],
            "support": "unconfirmed",
        },
    ]
    [request] = sent
    assert "telecom reporting" in request and "E-banking survey" in request
    for private in [
        "CV-9001",
        str(CITATIONS[0]["id"]),
        str(CITATIONS[0]["document_id"]),
    ]:
        assert private not in request


def test_the_summary_can_be_switched_off(
    axum: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DOXA_EVIDENCE_SUMMARY", "off")
    sent = gateway(monkeypatch, 500)
    reply = search().json()
    assert (reply["summary_status"], reply["summary"], sent) == ("off", [], [])
    assert reply["results"]["citations"] == CITATIONS


def test_chosen_filters_are_forwarded(
    axum: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DOXA_EVIDENCE_SUMMARY", "off")
    chosen = {
        "keywords": [],
        "kinds": ["experience"],
        "together": True,
        "status": "shortlisted",
        "version": 2,
    }
    assert search(**chosen).status_code == 200
    assert search().status_code == 200
    filtered, plain = axum
    assert {key: filtered[key] for key in chosen} == chosen
    # Axum reads the question only when no keyword list was chosen.
    assert plain["keywords"] is None
    assert search(kinds=["other"]).status_code == 422


def test_search_still_cites_when_the_model_is_down_or_missing(
    axum: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    gateway(monkeypatch, 503)
    reply = search().json()
    assert reply["summary_status"] == "unavailable"
    assert reply["results"] == RESULTS
    monkeypatch.delenv("QWEN_API_KEY")
    assert search().json()["summary_status"] == "not_configured"


def test_keywords_only_without_an_embedder(
    axum: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DOXA_EMBEDDER", "off")
    monkeypatch.setenv("DOXA_EVIDENCE_SUMMARY", "off")
    route.embedder.cache_clear()
    reply = search().json()
    assert reply["semantic"] == "off" and "semantic" not in axum[0]


@pytest.mark.parametrize("status", [403, 404])
def test_denials_pass_through_without_content(
    monkeypatch: pytest.MonkeyPatch, status: int
) -> None:
    monkeypatch.setenv("DOXA_ASSISTANT_TOKEN", "service")
    monkeypatch.setattr(
        route,
        "api_client",
        lambda token: httpx.AsyncClient(
            transport=httpx.MockTransport(lambda r: httpx.Response(status)),
            base_url="http://axum",
        ),
    )
    sent = gateway(monkeypatch, 500)
    response = search()
    assert response.status_code == status and not sent
    assert "citations" not in response.text
