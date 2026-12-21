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
    for key, value in {
        "DOXA_GUIDE_TOKEN": "private",
        "QWEN_CHAT_URL": "https://test.invalid/completions",
        "QWEN_MODEL": "qwen",
        "QWEN_API_KEY": "synthetic",
    }.items():
        monkeypatch.setenv(key, value)

    async def gateway(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer synthetic"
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
        assert "synthetic" not in response.text
