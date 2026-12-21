"""Every skill the assistant can use. Without the model, the first match answers."""

from assistant import change, history, status
from assistant.contract import Skill

SKILLS: list[Skill] = [
    change.skill,
    history.skill,
    status.skill,
]
