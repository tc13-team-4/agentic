"""What the chat panel, the orchestrator and each skill exchange."""

import json
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, Field, JsonValue

from qwen import Qwen

Role = Literal["manager", "hr", "recruiter", "coordinator", "assessor", "candidate"]
Text = Annotated[str, Field(min_length=1, max_length=1500)]


# The interface sends this and the choice value as the text of a clicked choice.
SELECTED = "Selected option "


class Message(BaseModel, extra="forbid"):
    role: Literal["user", "assistant"]
    content: Text


def user_messages(messages: list[Message]) -> str:
    """Replies can quote records, so only what the user typed goes to the model."""
    return json.dumps(
        [m.content for m in messages if m.role == "user"], ensure_ascii=False
    )


class ChatTurn(BaseModel, extra="forbid"):
    messages: list[Message] = Field(min_length=1, max_length=12)
    # The value of a choice the user clicked. Untrusted, so authorize it again.
    choice: str | None = Field(default=None, max_length=200)


class Choice(BaseModel, extra="forbid"):
    """An option the user may already see. `detail` tells equal labels apart."""

    label: Text
    detail: str = ""
    # "<skill name>:<value>" returns to the skill that offered it.
    value: str = Field(max_length=200)


class Link(BaseModel, extra="forbid"):
    label: Text
    href: str = Field(pattern=r"^/workspace([/?#]|$)")


class Block(BaseModel, extra="forbid"):
    """Structured content. The skill that emits a kind also owns its web renderer."""

    kind: str = Field(pattern=r"^[a-z_]+$")
    data: dict[str, JsonValue]


class ChatReply(BaseModel, extra="forbid"):
    message: Text
    choices: list[Choice] = []
    links: list[Link] = []
    blocks: list[Block] = []


@dataclass(frozen=True)
class Context:
    """`api` calls Axum as the signed-in user, so Axum decides what a skill can reach."""

    role: Role
    api: httpx.AsyncClient
    # None when the gateway is not configured. Skills must handle this and ProviderError.
    provider: Qwen | None


@dataclass(frozen=True)
class Skill:
    name: str
    # Shown to the user and the model, for example "check a request's status".
    description: str
    roles: frozenset[Role]
    # Recognizes a request for this skill when the model cannot be asked.
    pattern: re.Pattern[str]
    run: Callable[[ChatTurn, Context], Awaitable[ChatReply]]
