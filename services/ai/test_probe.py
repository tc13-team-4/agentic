import asyncio
import json

import httpx
import pytest

from probe import run


def test_opt_in_and_redaction(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    attempts = 0

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(401, text="private-key private-text")

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    assert asyncio.run(run([])) != 0
    assert attempts == 0
    assert asyncio.run(run(["--live"])) != 0
    assert attempts == 1
    output = capsys.readouterr()
    assert "credential" in output.out
    assert "private" not in output.out + output.err


def test_native_rejection_still_checks_validated_fallback(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        body = json.loads(request.content)
        if "tools" in body or "response_format" in body:
            return httpx.Response(400, text="private upstream text")
        if request.headers["authorization"] != "Bearer private-key":
            return httpx.Response(401)
        content = (
            '{"action":"preview","arguments":{"count":3}}'
            if "Preview" in str(body["messages"])
            else "BLUE"
        )
        return httpx.Response(
            200,
            json={"model": "test-qwen", "choices": [{"message": {"content": content}}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    assert asyncio.run(run(["--live"])) != 0
    output = capsys.readouterr().out
    assert "Native tool | Inconclusive" in output
    assert "Nested tool arguments | Inconclusive" in output
    assert "JSON fallback | Inconclusive" in output and "model unverified" in output
    assert "Model ID | Inconclusive" in output
    assert "private" not in output and "BLUE" not in output


@pytest.mark.parametrize("combined", [True, False])
def test_synthetic_interview(
    combined: bool, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        body = json.loads(request.content)
        last = body["messages"][-1]["content"]
        if last.startswith('{"topic"'):
            turn = json.loads(last)
            proposals: list[dict[str, object]] = []
            match turn["topic"]:
                case "jobTitle":
                    assert "two new contracts" in turn["messages"][-1]["content"]
                case "vacancies":
                    proposals = [
                        {"field": "jobTitle", "value": "Account Manager"},
                        {
                            "field": "vacancies",
                            "value": {"location": "Oran", "count": "2"},
                        },
                        {
                            "field": "vacancies",
                            "value": {"location": "Tlemcen", "count": "1"},
                        },
                    ]
                case "essential":
                    proposals = [
                        {
                            "field": "responsibilities",
                            "value": "Manage client renewals",
                        },
                        {"field": "essential", "value": "French"},
                        {"field": "essential", "value": "English"},
                        {"field": "trainable", "value": "CRM experience"},
                    ]
                    if combined:
                        proposals[1:3] = [
                            {"field": "essential", "value": "French and English"}
                        ]
                case "criteria":
                    assert turn["request"]["essential"] == ["French", "English"]
                    proposals = [
                        {
                            "field": "criteria",
                            "value": {
                                "skill": skill,
                                "method": "Role-play",
                                "criterion": "Explain a contract in " + skill,
                                "anchors": [
                                    "Unable",
                                    "Needs prompts",
                                    "Explains",
                                    "Clarifies",
                                    "Handles objections",
                                ],
                            },
                        }
                        for skill in ("French", "English")
                    ]
            content = json.dumps(
                {"message": "What would they do?", "proposals": proposals}
            )
        else:
            content = "BLUE"
        return httpx.Response(
            200, json={"model": "qwen", "choices": [{"message": {"content": content}}]}
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    asyncio.run(run(["--live"]))
    output = capsys.readouterr().out
    for label in [
        "English",
        "French",
        "Algerian Darija",
        "Mixed French and Darija",
        "System",
        "Multi-turn",
        "Invalid output rejected",
    ]:
        assert label + " | " in output
    assert (
        "Staffing interview | Inconclusive"
        if combined
        else "Staffing interview | Supported"
    ) in output
    assert "What would they do" not in output


def test_rate_limit_identifies_stopped_check(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        if request.headers["authorization"] != "Bearer private-key":
            return httpx.Response(401)
        if len(json.loads(request.content)["messages"]) > 1:
            return httpx.Response(429)
        return httpx.Response(
            200, json={"model": "qwen", "choices": [{"message": {"content": "BLUE"}}]}
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    assert asyncio.run(run(["--live"])) == 1
    output = capsys.readouterr().out
    assert "System | Inconclusive" in output and "429" in output
    assert "Multi-turn" not in output
