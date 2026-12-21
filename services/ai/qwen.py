"""Server-only ETIC chat completions client."""

import asyncio
import json
import os
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx
from pydantic import BaseModel

Mode = Literal["prompt", "schema", "tool"]
Messages = list[dict[str, str]]


class ProviderError(Exception):
    """Only fixed, safe messages may cross this boundary."""


class AccessDenied(ProviderError):
    pass


class RequestRejected(ProviderError):
    pass


class GatewayTimeout(ProviderError):
    pass


class RateLimited(ProviderError):
    pass


class InvalidResponse(ProviderError):
    def __init__(self) -> None:
        super().__init__(
            "Gateway returned an invalid response. Check chat compatibility."
        )


def status_error(status: int) -> ProviderError:
    if status in (401, 403):
        return AccessDenied(f"HTTP {status}. Check the ETIC credential and access.")
    if status == 404:
        return ProviderError("HTTP 404. Check the endpoint and model ID.")
    if status == 429:
        return RateLimited(
            "HTTP 429. Gateway rate limit reached. Wait before retrying."
        )
    if status < 500:
        return RequestRejected(
            f"Gateway rejected request (HTTP {status}). Check the model ID, format and feature support."
        )
    return ProviderError(f"HTTP {status}. Gateway unavailable. Try again later.")


def unique_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise InvalidResponse()
    return obj


def validate_json[T: BaseModel](raw: str, schema: type[T]) -> T:
    try:
        data = json.loads(raw, object_pairs_hook=unique_keys)
        return schema.model_validate(data, strict=True, extra="forbid")
    except (ValueError, TypeError, RecursionError):
        raise InvalidResponse() from None


@dataclass(frozen=True)
class Qwen:
    url: httpx.URL = field(repr=False)
    key: str = field(repr=False)
    model: str
    timeout: float

    @classmethod
    def from_env(cls) -> "Qwen":
        try:
            url = httpx.URL(os.getenv("QWEN_CHAT_URL", ""))
            key = os.getenv("QWEN_API_KEY", "").strip()
            model = os.getenv("QWEN_MODEL", "").strip()
            timeout = float(os.getenv("QWEN_TIMEOUT_SECONDS", "20"))
            if (
                url.scheme == "https"
                and url.host
                and not url.userinfo
                and not url.query
                and not url.fragment
                and key
                and key.isascii()
                and key.isprintable()
                and model
                and 0 < timeout <= 20
            ):
                return cls(url, key, model, timeout)
        except (httpx.InvalidURL, ValueError):
            pass
        raise ProviderError(
            "Configure QWEN_CHAT_URL (HTTPS), QWEN_API_KEY, QWEN_MODEL and QWEN_TIMEOUT_SECONDS (0 < seconds <= 20)."
        )

    @asynccontextmanager
    async def _response(
        self, messages: Messages, **options: object
    ) -> AsyncIterator[tuple[httpx.Response, float]]:
        body = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.2,
            **options,
        }
        headers = {"Authorization": f"Bearer {self.key}"}
        deadline = asyncio.get_running_loop().time() + self.timeout
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                for attempt in range(2):
                    request = client.build_request(
                        "POST", self.url, headers=headers, json=body
                    )
                    async with asyncio.timeout_at(deadline):
                        if attempt:
                            await asyncio.sleep(0.2)
                        response = await client.send(request, stream=True)
                    try:
                        if response.is_success:
                            yield response, deadline
                            return
                        if (
                            attempt
                            or response.status_code not in (502, 503, 504)
                            or "retry-after" in response.headers
                        ):
                            raise status_error(response.status_code)
                    finally:
                        await response.aclose()
        except (TimeoutError, httpx.TimeoutException):
            raise GatewayTimeout("Gateway timed out. Try again later.") from None
        except httpx.HTTPError:
            raise ProviderError("Gateway unavailable. Check network and TLS.") from None
        except (
            KeyError,
            TypeError,
            IndexError,
            ValueError,
            AttributeError,
            RecursionError,
        ):
            raise InvalidResponse() from None

    async def _message(
        self, messages: Messages, **options: object
    ) -> tuple[dict[str, Any], bool]:
        async with self._response(messages, **options) as (response, deadline):
            async with asyncio.timeout_at(deadline):
                await response.aread()
            data = response.json(object_pairs_hook=unique_keys)
            choice = data["choices"][0]
            message = choice["message"]
            if (
                not isinstance(message, dict)
                or message.get("refusal")
                or message.get("role", "assistant") != "assistant"
                or message.get("function_call") is not None
                or choice.get("finish_reason")
                not in (
                    None,
                    "stop",
                    *(["tool_calls"] if message.get("tool_calls") else []),
                )
            ):
                raise InvalidResponse()
            returned = data.get("model")
            # ETIC strips the routing prefix but retains the full vendor/model ID.
            routed = (
                self.model.count("/") == 2 and self.model.partition("/")[2] == returned
            )
            return message, returned == self.model or routed

    async def chat(self, messages: Messages) -> str:
        text, _ = await self.completion(messages)
        return text

    async def completion(self, messages: Messages) -> tuple[str, bool]:
        """Return text and whether the gateway reported the requested model ID."""
        message, matched = await self._message(messages)
        value = message.get("content")
        if isinstance(value, str) and value.strip() and not message.get("tool_calls"):
            return value, matched
        raise InvalidResponse()

    async def structured[T: BaseModel](
        self,
        messages: Messages,
        schema: type[T],
        *,
        mode: Mode = "prompt",
    ) -> T:
        name = schema.__name__
        spec = schema.model_json_schema()
        try:
            if mode == "tool":
                function = {"name": name, "parameters": spec}
                message, _ = await self._message(
                    messages,
                    tools=[{"type": "function", "function": function}],
                    tool_choice={"type": "function", "function": {"name": name}},
                )
                [call] = message["tool_calls"]
                if call["type"] != "function" or call["function"]["name"] != name:
                    raise InvalidResponse()
                raw = call["function"]["arguments"]
            elif mode == "schema":
                response_format = {
                    "type": "json_schema",
                    "json_schema": {"name": name, "schema": spec, "strict": True},
                }
                message, _ = await self._message(
                    messages, response_format=response_format
                )
                if message.get("tool_calls"):
                    raise InvalidResponse()
                raw = message["content"]
            else:
                instruction = (
                    "Return ONLY JSON matching this schema, without markdown:\n"
                    + json.dumps(spec)
                )
                if messages[0]["role"] == "system":
                    instruction = messages[0]["content"] + "\n" + instruction
                    messages = messages[1:]
                raw = await self.chat(
                    [{"role": "system", "content": instruction}, *messages]
                )
                # The model sometimes wraps the whole object despite the instruction.
                if fenced := re.fullmatch(
                    r"\s*```(?:json)?\n(.*)\n```\s*", raw, re.DOTALL
                ):
                    raw = fenced[1]
            if not isinstance(raw, str):
                raise InvalidResponse()
            return validate_json(raw, schema)
        except (ValueError, KeyError, IndexError, TypeError, RecursionError):
            raise InvalidResponse() from None

    async def stream(self, messages: Messages) -> AsyncIterator[str]:
        async with self._response(messages, stream=True) as (response, deadline):
            if (
                response.headers.get("content-type", "").split(";")[0].strip()
                != "text/event-stream"
            ):
                raise InvalidResponse()
            received = False
            lines = response.aiter_lines()
            while True:
                # Do not cancel consumer code while it is processing a chunk.
                if asyncio.get_running_loop().time() >= deadline:
                    raise TimeoutError
                async with asyncio.timeout_at(deadline):
                    line = await anext(lines, None)
                if line is None:
                    raise InvalidResponse()
                if not line or line.startswith(":"):
                    continue
                if not line.startswith("data:"):
                    raise InvalidResponse()
                data = line[5:].strip()
                if data == "[DONE]" and received:
                    return
                event = json.loads(data, object_pairs_hook=unique_keys)
                if event.get("choices") == [] and "usage" in event:
                    continue
                choice = event["choices"][0]
                delta = choice["delta"]
                if (
                    delta.get("tool_calls")
                    or delta.get("function_call")
                    or choice.get("finish_reason")
                    not in (
                        None,
                        "stop",
                    )
                ):
                    raise InvalidResponse()
                content = delta.get("content")
                if content is not None and not isinstance(content, str):
                    raise InvalidResponse()
                if content:
                    received = True
                    yield content
