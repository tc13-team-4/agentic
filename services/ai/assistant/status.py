"""Current status of the staffing requests the user can open. It changes nothing."""

import re
from collections import Counter

from assistant.contract import ChatReply, ChatTurn, Context, Skill
from assistant.requests import FORM, SHOWN, Summary, choices, list_requests, named, when

NEXT = {
    "submitted": "It is waiting for HR’s review.",
    "clarification": "HR asked a question. The manager needs to reply and resubmit.",
    "approved": "HR approved it, and the recruiter can prepare the posting.",
    "denied": "HR denied it. Open the request to read the reason.",
}


def describe(request: Summary) -> str:
    if request.status == "draft":
        return (
            f"{request.title} is a draft, last saved on {when(request.updated_at)}, "
            "Algiers time. HR cannot see it until you submit it."
        )
    state = f"{request.title} has the status “{request.state}”."
    if sent := request.submission:
        state += (
            f" {sent.submitted_by} sent revision {sent.revision} to HR on "
            f"{when(sent.submitted_at)}, Algiers time."
        )
    if following := NEXT.get(request.status):
        state += f" {following}"
    return state


async def run(turn: ChatTurn, context: Context) -> ChatReply:
    requests = await list_requests(context)
    if not requests:
        if context.role == "hr":
            return ChatReply(message="No staffing request has been submitted yet.")
        return ChatReply(message="You have no staffing requests yet.", links=[FORM])
    if turn.choice is not None:
        chosen = turn.choice.partition(":")[2]
        matches = [request for request in requests if request.id == chosen]
        if not matches:
            return ChatReply(message="That request is not available to your account.")
    else:
        matches = named(turn.messages[-1].content, requests)
    if len(matches) == 1:
        [request] = matches
        return ChatReply(message=describe(request), links=[request.link])
    if matches:
        return ChatReply(
            message=f"{len(matches)} requests match. Which one do you mean?"
            + (f" These are the {SHOWN} latest." if len(matches) > SHOWN else ""),
            choices=choices("status", matches),
        )
    totals = Counter(request.state.lower() for request in requests)
    counts = ", ".join(f"{count} {status}" for status, count in sorted(totals.items()))
    return ChatReply(
        message=f"You can open {len(requests)} staffing "
        + ("request" if len(requests) == 1 else "requests")
        + f": {counts}."
        + (f" These are the {SHOWN} latest." if len(requests) > SHOWN else "")
        + " Name one to see its status.",
        links=[
            r.link.model_copy(update={"label": f"{r.title} · {r.detail}"})
            for r in requests[:SHOWN]
        ],
    )


skill = Skill(
    name="status",
    description="check the status of staffing requests",
    roles=frozenset({"manager", "hr"}),
    pattern=re.compile(
        r"\b(status|state|where|submitted|sent|requests?|drafts?|statut|état|où|"
        r"avancement|suivi|soumise?s?|envoyée?s?|demandes?|brouillons?)\b",
        re.IGNORECASE,
    ),
    run=run,
)
