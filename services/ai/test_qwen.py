import asyncio
import json

import httpx
import pytest
from pydantic import BaseModel

from qwen import Mode, ProviderError, Qwen

messages = [
    {"role": "system", "content": "Remember a color."},
    {"role": "user", "content": "Green"},
    {"role": "assistant", "content": "OK"},
    {"role": "user", "content": "Which color?"},
]


def test_conversation(monkeypatch: pytest.MonkeyPatch) -> None:
    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        body = json.loads(request.content)
        assert body["model"] == "qwen"
        assert body["messages"] == messages
        assert request.headers["authorization"] == "Bearer private-key"
        assert request.extensions["timeout"]["read"] == 3
        return httpx.Response(
            200, json={"choices": [{"message": {"content": "Green"}}]}
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    assert asyncio.run(Qwen.from_env().chat(messages)) == "Green"


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("QWEN_CHAT_URL", "http://test.invalid"),
        ("QWEN_CHAT_URL", "https://user:private@test.invalid"),
        ("QWEN_CHAT_URL", "https://test.invalid/?key=private"),
        ("QWEN_MODEL", " "),
        ("QWEN_API_KEY", ""),
        ("QWEN_API_KEY", "secret\nheader"),
        ("QWEN_TIMEOUT_SECONDS", "nan"),
        ("QWEN_TIMEOUT_SECONDS", "0"),
        ("QWEN_TIMEOUT_SECONDS", "21"),
    ],
)
def test_requires_safe_server_config(
    monkeypatch: pytest.MonkeyPatch, key: str, value: str
) -> None:
    monkeypatch.setenv(key, value)
    with pytest.raises(ProviderError, match="Configure QWEN"):
        Qwen.from_env()


@pytest.mark.parametrize(
    ("status", "reason"),
    [
        (401, "credential"),
        (403, "credential"),
        (404, "model"),
        (400, "model ID"),
        (429, "rate"),
        (503, "unavailable"),
        (200, "invalid"),
    ],
)
def test_safe_failure(
    monkeypatch: pytest.MonkeyPatch, status: int, reason: str
) -> None:
    attempts = 0

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(status, text="private upstream text")

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    with pytest.raises(ProviderError, match=reason) as exc:
        asyncio.run(Qwen.from_env().chat(messages))
    assert "private" not in str(exc.value)
    assert attempts == (2 if status == 503 else 1)


FENCED = '```json\n{"number":7}\n```'


def test_request_deadline(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("QWEN_TIMEOUT_SECONDS", "0.02")

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        await asyncio.sleep(0.1)
        raise AssertionError("Missed the deadline")

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    with pytest.raises(ProviderError, match="timed out"):
        asyncio.run(Qwen.from_env().chat(messages))


@pytest.mark.parametrize("mode", ["prompt", "schema", "tool"])
@pytest.mark.parametrize(
    "raw",
    [
        '{"number":7}',
        '{"number":"7"}',
        '{"number":1,"number":7}',
        '{"number":7,"write":true}',
        "oops",
        FENCED,
        "Here it is:\n" + FENCED,
    ],
)
def test_validate_proposal(
    monkeypatch: pytest.MonkeyPatch, mode: Mode, raw: str
) -> None:
    class Preview(BaseModel, extra="forbid"):
        number: int

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        body = json.loads(request.content)
        msg: dict[str, object] = {"content": raw}
        if mode == "tool":
            assert body["tools"][0]["function"]["name"] == "Preview"
            msg = {
                "tool_calls": [
                    {
                        "type": "function",
                        "function": {"name": "Preview", "arguments": raw},
                    }
                ]
            }
        elif mode == "schema":
            assert body["response_format"]["type"] == "json_schema"
        else:
            assert "tools" not in body and "response_format" not in body
            assert "number" in body["messages"][0]["content"]
        return httpx.Response(200, json={"choices": [{"message": msg}]})

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    result = Qwen.from_env().structured(messages, Preview, mode=mode)
    if raw == '{"number":7}' or (mode == "prompt" and raw == FENCED):
        assert asyncio.run(result) == Preview(number=7)
    else:
        with pytest.raises(ProviderError):
            asyncio.run(result)


@pytest.mark.parametrize("end", ["data: [DONE]\n\n", "", "data: invalid\n\n"])
def test_stream_requires_complete_events(
    monkeypatch: pytest.MonkeyPatch, end: str
) -> None:
    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        assert json.loads(request.content)["stream"] is True
        events = "".join(
            "data: " + json.dumps({"choices": [{"delta": {"content": part}}]}) + "\n\n"
            for part in ("Gr", "een")
        )
        return httpx.Response(
            200, headers={"Content-Type": "text/event-stream"}, text=events + end
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)

    async def read() -> list[str]:
        return [part async for part in Qwen.from_env().stream(messages)]

    if "DONE" in end:
        assert asyncio.run(read()) == ["Gr", "een"]
    else:
        with pytest.raises(ProviderError):
            asyncio.run(read())


@pytest.mark.parametrize("calls", [["delete"], ["Preview", "Preview"], []])
def test_only_one_allowlisted_tool(
    monkeypatch: pytest.MonkeyPatch, calls: list[str]
) -> None:
    class Preview(BaseModel, extra="forbid"):
        number: int

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        tool_calls = [
            {
                "type": "function",
                "function": {"name": name, "arguments": '{"number":1}'},
            }
            for name in calls
        ]
        return httpx.Response(
            200, json={"choices": [{"message": {"tool_calls": tool_calls}}]}
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    with pytest.raises(ProviderError):
        asyncio.run(Qwen.from_env().structured(messages, Preview, mode="tool"))


@pytest.mark.parametrize(
    "message",
    [
        {"content": "ok", "function_call": {"name": "unexpected", "arguments": "{}"}},
        {"content": "ok", "role": "user"},
    ],
)
def test_unexpected_completion(
    monkeypatch: pytest.MonkeyPatch, message: dict[str, object]
) -> None:
    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"message": message}]})

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    with pytest.raises(ProviderError):
        asyncio.run(Qwen.from_env().chat(messages))


def test_slow_stream_consumer_keeps_control(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("QWEN_TIMEOUT_SECONDS", "0.15")

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            text='data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)

    async def consume() -> None:
        async for part in Qwen.from_env().stream(messages):
            assert part == "ok"
            await asyncio.sleep(0.2)

    with pytest.raises(ProviderError, match="timed out"):
        asyncio.run(consume())


def test_reject_tool_finish_without_call(monkeypatch: pytest.MonkeyPatch) -> None:
    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {"finish_reason": "tool_calls", "message": {"content": "OK"}}
                ]
            },
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    with pytest.raises(ProviderError):
        asyncio.run(Qwen.from_env().chat(messages))


@pytest.mark.parametrize(
    ("returned", "match"),
    [
        ("vendor/model", True),
        ("route/vendor/model", True),
        ("other/model", False),
        ("model", False),
        ("", False),
    ],
)
def test_gateway_can_omit_only_the_routing_prefix(
    monkeypatch: pytest.MonkeyPatch, returned: str, match: bool
) -> None:
    monkeypatch.setenv("QWEN_MODEL", "route/vendor/model")

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        assert json.loads(request.content)["model"] == "route/vendor/model"
        return httpx.Response(
            200, json={"model": returned, "choices": [{"message": {"content": "OK"}}]}
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    assert asyncio.run(Qwen.from_env().completion(messages)) == ("OK", match)


@pytest.mark.parametrize(
    ("reason", "accepted"),
    [("stop", True), ("tool_calls", True), (None, True), ("length", False)],
)
def test_forced_tool_finish_reason(
    monkeypatch: pytest.MonkeyPatch, reason: str | None, accepted: bool
) -> None:
    class Preview(BaseModel, extra="forbid"):
        number: int

    async def send(
        self: httpx.AsyncClient, request: httpx.Request, **kwargs: object
    ) -> httpx.Response:
        call = {
            "type": "function",
            "function": {"name": "Preview", "arguments": '{"number":1}'},
        }
        return httpx.Response(
            200,
            json={
                "choices": [
                    {"finish_reason": reason, "message": {"tool_calls": [call]}}
                ]
            },
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    result = Qwen.from_env().structured(messages, Preview, mode="tool")
    if accepted:
        assert asyncio.run(result) == Preview(number=1)
    else:
        with pytest.raises(ProviderError):
            asyncio.run(result)
