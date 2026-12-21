import json

import httpx
import pytest
from fastapi.testclient import TestClient

from main import app

turn = {
    "topic": "essential",
    "request": {"jobTitle": "Account Manager"},
    "messages": [{"role": "user", "content": "Il faut parler français."}],
}


def test_guide_is_private_by_default() -> None:
    assert TestClient(app).post("/staffing/guide", json=turn).status_code == 403


@pytest.mark.parametrize("valid", [True, False])
def test_qwen_proposals_require_validation(
    monkeypatch: pytest.MonkeyPatch, valid: bool
) -> None:
    monkeypatch.setenv("DOXA_GUIDE_TOKEN", "private")

    async def gateway(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer private-key"
        assert json.loads(request.content)["model"] == "qwen"
        result = {
            "message": "Confirmez-vous cette compétence ?",
            "proposals": [
                {"field": "essential" if valid else "submit", "value": "French"}
            ],
        }
        return httpx.Response(
            200,
            request=request,
            json={"choices": [{"message": {"content": json.dumps(result)}}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", gateway)
    response = TestClient(app).post(
        "/staffing/guide", json=turn, headers={"Authorization": "Bearer private"}
    )
    if valid:
        assert response.json()["proposals"] == [
            {"field": "essential", "value": "French"}
        ]
    else:
        assert response.status_code == 502
        assert "private-key" not in response.text


@pytest.mark.parametrize(
    ("failure", "expected"),
    [
        (401, 503),
        (429, 429),
        (400, 502),
        (503, 503),
        ("timeout", 504),
        ("broken", 502),
        ("offline", 503),
    ],
)
def test_guide_recovers_without_echoing_gateway_data(
    monkeypatch: pytest.MonkeyPatch, failure: int | str, expected: int
) -> None:
    monkeypatch.setenv("DOXA_GUIDE_TOKEN", "private")

    async def gateway(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        if failure == "timeout":
            raise httpx.ReadTimeout("test-secret")
        if failure == "offline":
            raise httpx.ConnectError("test-secret")
        return httpx.Response(
            200 if failure == "broken" else int(failure),
            request=request,
            text="test-secret",
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", gateway)
    response = TestClient(app).post(
        "/staffing/guide", json=turn, headers={"Authorization": "Bearer private"}
    )
    assert response.status_code == expected
    assert "test-secret" not in response.text


@pytest.mark.parametrize(
    "button", ["Give me examples", "Help me decide", "I’m not sure"]
)
@pytest.mark.parametrize("typed", ["Je cherche un commercial", None])
def test_buttons_do_not_set_the_reply_language(
    monkeypatch: pytest.MonkeyPatch, button: str, typed: str | None
) -> None:
    monkeypatch.setenv("DOXA_GUIDE_TOKEN", "private")
    sent: list[str] = []

    async def gateway(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        data = json.loads(json.loads(request.content)["messages"][-1]["content"])
        sent.extend(m["content"] for m in data["messages"])
        content = json.dumps({"message": "Pourquoi ?", "proposals": []})
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}}]}
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", gateway)
    messages = [{"role": "user", "content": text} for text in (typed, button) if text]
    response = TestClient(app).post(
        "/staffing/guide",
        json={**turn, "messages": messages},
        headers={"Authorization": "Bearer private"},
    )
    assert response.status_code == 200
    if typed:
        assert sent[0] == typed
        assert button in sent[1] and "not typed by the manager" in sent[1]
    else:
        assert sent == [button]
