"""Every skill the assistant can use. Without the model, the first match answers."""

from assistant import change, status
from assistant.contract import Skill

SKILLS: list[Skill] = [
    change.skill,
    status.skill,
]
