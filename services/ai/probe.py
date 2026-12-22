"""Opt-in, synthetic ETIC checks. Never print prompts, model output or credentials."""

import asyncio
import sys
from collections.abc import Awaitable, Callable
from dataclasses import replace
from functools import partial
from time import perf_counter
from typing import Literal

from pydantic import BaseModel, Field

from guide import Entry, Evaluation, Message, Reply, Turn, Vacancy, suggest
from qwen import (
    AccessDenied,
    GatewayTimeout,
    InvalidResponse,
    Messages,
    Mode,
    ProviderError,
    Qwen,
    RateLimited,
    validate_json,
)


class PreviewCount(BaseModel, extra="forbid"):
    count: int = Field(ge=1, le=5)


class Preview(BaseModel, extra="forbid"):
    action: Literal["preview"]
    arguments: PreviewCount


def user(text: str) -> Messages:
    return [{"role": "user", "content": text}]


async def interview(provider: Qwen) -> bool:
    """Use only fixed manager confirmations. Never apply a model proposal."""
    history = [
        Message(
            role="assistant",
            content="What role are you hiring for? Start with a working job title.",
        )
    ]
    request: dict[str, object] = {"department": "Sales"}

    async def ask(topic: str, text: str) -> Reply:
        history.append(Message(role="user", content=text))
        reply = await suggest(
            provider, Turn(topic=topic, messages=history, request=request)
        )
        history.append(Message(role="assistant", content=reply.message))
        return reply

    first = await ask(
        "jobTitle",
        "We have signed two new contracts in western Algeria. I need someone to manage those clients, but I don't really know what skills they should have or how to evaluate them.",
    )
    if first.message.count("?") != 1 or any(
        p.field in ("criteria", "vacancies", "essential", "trainable")
        for p in first.proposals
    ):
        return False
    role = await ask(
        "vacancies",
        "Use Account Manager in Sales. Propose this title and two vacancies in Oran and one in Tlemcen.",
    )
    sites = [{"location": "Oran", "count": "2"}, {"location": "Tlemcen", "count": "1"}]
    if (
        not any(
            p.field == "jobTitle" and p.value == "Account Manager"
            for p in role.proposals
        )
        or sorted(
            [p.value.model_dump() for p in role.proposals if isinstance(p, Vacancy)],
            key=lambda s: s["location"],
        )
        != sites
    ):
        return False
    request.update(jobTitle="Account Manager", vacancies=sites)
    requirements = await ask(
        "essential",
        "Propose managing client renewals as a duty, French and English as separate essential skills, and CRM experience as trainable.",
    )
    entries = [
        (p.field, p.value.lower())
        for p in requirements.proposals
        if isinstance(p, Entry)
    ]
    if sorted(value for field, value in entries if field == "essential") != [
        "english",
        "french",
    ]:
        return False
    if not all(
        any(field == kind and term in value for field, value in entries)
        for kind, term in [
            ("trainable", "crm"),
            ("responsibilities", "renew"),
        ]
    ):
        return False
    request.update(
        essential=["French", "English"],
        trainable=["CRM experience"],
        responsibilities=["Manage client renewals"],
    )
    grid = await ask(
        "criteria",
        "How can I evaluate these languages? Suggest one criterion per language with five scoring levels for each.",
    )
    criteria = [p.value for p in grid.proposals if isinstance(p, Evaluation)]
    return sorted(c.skill for c in criteria) == ["English", "French"] and all(
        len(set(c.anchors)) == 5 for c in criteria
    )


async def run(args: list[str]) -> int:
    if args != ["--live"]:
        print("Untested. Use --live only with the supplied ETIC development gateway.")
        return 2
    try:
        provider = Qwen.from_env()
    except ProviderError as error:
        print("Untested.", error)
        return 2

    passed = True
    matched = False

    def report(label: str, ok: bool, detail: str) -> None:
        nonlocal passed
        if ok and not matched:
            ok = False
            detail += " (gateway only, model unverified)"
        passed &= ok
        status = "Supported" if ok else "Inconclusive"
        print(f"{label} | {status} | {detail}", flush=True)

    async def check(label: str, probe: Callable[[], Awaitable[bool]]) -> None:
        start = perf_counter()
        try:
            ok = await probe()
            detail = "matched" if ok else "unexpected result, review this capability"
        except RateLimited as error:
            report(label, False, f"{(perf_counter() - start) * 1000:.0f} ms · {error}")
            raise
        except ProviderError as error:
            ok, detail = False, str(error)
        report(label, ok, f"{(perf_counter() - start) * 1000:.0f} ms · {detail}")

    basic = user("Reply with just BLUE.")

    async def auth() -> bool:
        try:
            await replace(provider, key="synthetic-invalid").chat(basic)
        except AccessDenied:
            return True
        return False

    async def deadline() -> bool:
        try:
            await replace(provider, timeout=0.01).chat(basic)
        except GatewayTimeout:
            return True
        return False

    async def stream() -> bool:
        parts = [part async for part in provider.stream(basic)]
        return "".join(parts).strip() == "BLUE"

    async def exact(messages: Messages, expected: str) -> bool:
        return (await provider.chat(messages)).strip() == expected

    async def invalid() -> bool:
        text = await provider.chat(basic)
        try:
            validate_json(text, Preview)
        except InvalidResponse:
            return text.strip() == "BLUE"
        return False

    async def tool() -> bool:
        result = await provider.structured(
            user("Propose a preview for three items."), PreviewCount, mode="tool"
        )
        return result.count == 3

    async def preview(mode: Mode) -> bool:
        result = await provider.structured(
            user("Propose a preview for three items."), Preview, mode=mode
        )
        return result.arguments.count == 3

    try:
        start = perf_counter()
        answer, matched = await provider.completion(basic)
    except ProviderError as error:
        report(
            "Authenticated chat",
            False,
            f"{(perf_counter() - start) * 1000:.0f} ms · {error} Remaining checks untested.",
        )
        return 1
    try:
        report(
            "Authenticated chat",
            answer.strip() == "BLUE",
            f"{(perf_counter() - start) * 1000:.0f} ms · credential accepted, checking exact reply",
        )
        report(
            "Model ID",
            matched,
            "matched vendor and model"
            if matched
            else "missing or different response model, check routing",
        )
        await check("Invalid credential rejected", auth)
        system = [
            {"role": "system", "content": "Always reply with just GREEN."},
            *user("Reply BLUE."),
        ]
        await check("System", lambda: exact(system, "GREEN"))
        conversation = [
            *user("Remember the code LIME."),
            {"role": "assistant", "content": "OK."},
            *user("Reply with just the code."),
        ]
        await check("Multi-turn", lambda: exact(conversation, "LIME"))
        for label, question, answer in [
            (
                "English",
                "Two jobs here and three there. Reply with just the total as a digit.",
                "5",
            ),
            (
                "French",
                "Trois postes ici et quatre là-bas. Donne uniquement le total en chiffre.",
                "7",
            ),
            (
                "Algerian Darija",
                "عندنا زوج مناصب هنا وزوج لهيه. شحال كامل؟ جاوب غير بالرقم.",
                "4",
            ),
            (
                "Mixed French and Darija",
                "3 postes à Oran w zouj à Tlemcen w wahed à Alger. Chhal en tout ? Réponds par un chiffre.",
                "6",
            ),
        ]:
            await check(label, partial(exact, user(question), answer))
        await check("Native schema", lambda: preview("schema"))
        await check("Native tool", tool)
        await check("Nested tool arguments", lambda: preview("tool"))
        await check("JSON fallback", lambda: preview("prompt"))
        await check("Invalid output rejected", invalid)
        await check("Streaming", stream)
        await check("Staffing interview", lambda: interview(provider))
        await check("Client timeout", deadline)
    except RateLimited:
        print("Stopped. Remaining checks untested.")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(run(sys.argv[1:])))
