"""Every skill the assistant can use. Without the model, the first match answers."""

from assistant import change, fill, history, status
from assistant.contract import Skill

SKILLS: list[Skill] = [
    change.skill,
    fill.skill,
    history.skill,
    status.skill,
]
