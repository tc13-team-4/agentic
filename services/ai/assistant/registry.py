"""Every skill the assistant can use. Without the model, the first match answers."""

from assistant import change, fill, history, plan, status
from assistant.contract import Skill

SKILLS: list[Skill] = [
    change.skill,
    fill.skill,
    history.skill,
    plan.skill,
    status.skill,
]
