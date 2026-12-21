import os
import secrets
from typing import Annotated

import httpx
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ValidationError

from assistant.contract import ChatReply, ChatTurn, Context, Role
from assistant.orchestrator import answer, build
from assistant.registry import SKILLS
from qwen import ProviderError, Qwen

router = APIRouter()
graph = build(SKILLS)


class Identity(BaseModel):
    role: Role


def api_client(authorization: str) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url="http://127.0.0.1:8080",
        headers={"Authorization": authorization},
        timeout=10,
    )


@router.post("/assistant/chat")
async def chat(
    turn: ChatTurn,
    x_doxa_service: Annotated[str, Header()] = "",
    authorization: Annotated[str, Header()] = "",
) -> ChatReply:
    """The service token admits the web server. The bearer token is the user's own."""
    token = os.getenv("DOXA_ASSISTANT_TOKEN")
    if not token or not secrets.compare_digest(token.encode(), x_doxa_service.encode()):
        raise HTTPException(403)
    try:
        provider = Qwen.from_env()
    except ProviderError:
        provider = None
    try:
        async with api_client(authorization) as api:
            response = await api.get("/v1/me")
            response.raise_for_status()
            role = Identity.model_validate_json(response.content).role
            return await answer(graph, turn, Context(role, api, provider))
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        raise HTTPException(status if status in (401, 403) else 503) from None
    except (httpx.HTTPError, ProviderError, ValidationError):
        raise HTTPException(503, "Assistant unavailable") from None
