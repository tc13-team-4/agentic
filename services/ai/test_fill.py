from datetime import date
from typing import Any

import pytest

from assistant import fill
from assistant.contract import Message
from qwen import GatewayTimeout, InvalidResponse, Qwen
from test_assistant import DATE, A, Axum, Model, ask, edits, row

NEED = "We need two backend developers in Algiers next month, with Rust and PostgreSQL."
FILL = {"skill": "fill"}
FACTS: dict[str, Any] = {
    "job_title": "backend developer",
    "vacancies": [{"location": "Algiers", "count": 2}],
    "skills": [{"name": "Rust"}, {"name": "PostgreSQL"}],
}
TODAY = date(2026, 12, 21)


def user(*texts: str) -> list[Message]:
    return [Message(role="user", content=text) for text in texts]


def check(facts: dict[str, Any], *said: str) -> tuple[dict[str, Any], list[str]]:
    return fill.check(fill.Facts.model_validate(facts), list(said), TODAY)


def test_the_acceptance_sentence_fills_stated_facts_and_asks_for_the_rest() -> None:
    axum = Axum([])
    reply = ask(NEED, axum, Model(FILL, FACTS))
    [block] = reply.blocks
    assert block.kind == "staffing_fill"
    assert block.data == {
        "jobTitle": "Backend developer",
        "department": "",
        "justification": "",
        "targetDate": "",
        "vacancies": [{"location": "Algiers", "count": "2"}],
        "responsibilities": [],
        "essential": [],
        "preferred": [],
        "trainable": [],
        "uncategorized": ["Rust", "PostgreSQL"],
    }
    assert "exact target date" in reply.message
    assert "essential, preferred or trainable: Rust, PostgreSQL" in reply.message
    assert "Left empty: the hiring justification, the responsibilities" in reply.message
    assert "Nothing is saved" in reply.message
    assert not axum.calls


def test_values_the_manager_never_stated_are_dropped() -> None:
    invented = {
        "job_title": "senior backend developer",
        "department": "Engineering",
        "justification": "The team is growing fast.",
        "target_date": "2027-01-15",
        "vacancies": [{"location": "Oran", "count": 3}],
        "responsibilities": ["Design APIs"],
        "skills": [
            {"name": "Rust", "category": "essential"},
            {"name": "Docker", "category": "preferred"},
        ],
    }
    data, questions = check(invented, NEED)
    assert data.pop("uncategorized") == ["Rust"]
    assert not any(data.values())
    assert len(questions) == 4


def test_a_later_answer_completes_the_same_preview() -> None:
    answer = "1 April 2099. Rust is essential and PostgreSQL can be learned."
    complete = {
        **FACTS,
        "target_date": "2099-04-01",
        "skills": [
            {"name": "Rust", "category": "essential"},
            {"name": "PostgreSQL", "category": "trainable"},
        ],
    }
    # Accepting the first card early does not lose what was already said.
    history = user(NEED, answer)
    history.insert(
        1, Message(role="assistant", content="Review these. Added to the form.")
    )
    model = Model(FILL, complete)
    reply = ask(history, Axum([]), model)
    assert NEED in model.seen[1]
    data = reply.blocks[0].data
    assert (data["targetDate"], data["essential"]) == ("2099-04-01", ["Rust"])
    assert (data["trainable"], data["uncategorized"]) == (["PostgreSQL"], [])
    assert "still need" not in reply.message


def test_answered_cards_do_not_leak_into_the_next_request() -> None:
    history = user(NEED, "We need one designer in Oran")
    history.insert(
        1, Message(role="assistant", content="Review these. Preview dismissed.")
    )
    model = Model(FILL, {"job_title": "designer"})
    ask(history, Axum([]), model)
    assert "backend" not in model.seen[1]
    history[1:] = [
        Message(role="assistant", content="Review these. Added to the form."),
        *user("Set the date to 2 May 2099"),
    ]
    model = Model({"skill": "change"}, edits(DATE))
    ask(history, Axum([row(A, "Account Manager")]), model)
    assert "backend" not in model.seen[1]


def test_french_keeps_the_managers_words() -> None:
    said = "Il nous faut trois développeurs à Tizi Ouzou le 1er avril 2099. "
    said += "L'anglais est obligatoire, Excel serait un plus."
    facts = {
        "job_title": "développeur",
        "target_date": "2099-04-01",
        "vacancies": [{"location": "Tizi Ouzou", "count": 3}],
        "skills": [
            {"name": "anglais", "category": "essential"},
            {"name": "Excel", "category": "preferred"},
        ],
    }
    data, questions = check(facts, said)
    assert data["jobTitle"] == "Développeur"
    assert data["targetDate"] == "2099-04-01"
    assert (data["essential"], data["preferred"]) == (["anglais"], ["Excel"])
    assert not questions


@pytest.mark.parametrize(
    ("said", "clear"),
    [
        ("on 2099-04-01", True),
        ("April 1st, 2099", True),
        ("the 1st of April 2099", True),
        ("في 1 أفريل 2099", True),
        ("13/04/2099", False),
        ("01/04/2099", False),
        ("1 April", False),
        ("next April", False),
    ],
)
def test_only_an_exact_stated_date_is_kept(said: str, clear: bool) -> None:
    data, questions = check({"target_date": "2099-04-01"}, said)
    assert data["targetDate"] == ("2099-04-01" if clear else "")
    assert any("exact target date" in q for q in questions) is not clear


def test_past_dates_and_unclear_counts_become_questions() -> None:
    facts = {
        "target_date": "2020-04-01",
        "vacancies": [{"location": "Oran"}, {"location": "Algiers", "count": 5}],
    }
    data, questions = check(facts, "5 people in Oran and Algiers on 2020-04-01")
    assert data["vacancies"][0] == {"location": "Oran", "count": ""}
    assert "a target date that is today or later" in questions
    assert "how many vacancies in Oran, in digits" in questions
    # A number inside a date is not a head count.
    data, _ = check(
        {"vacancies": [{"location": "Oran", "count": 7}]}, "Oran 7 May 2099"
    )
    assert data["vacancies"] == [{"location": "Oran", "count": ""}]


def test_similar_skill_names_do_not_support_each_other() -> None:
    facts = {"skills": [{"name": n} for n in ("Java", "C", "C++")]}
    data, _ = check(facts, "We need JavaScript and C++")
    assert data["uncategorized"] == ["C++"]


@pytest.mark.parametrize(
    "model",
    [
        None,
        Model(GatewayTimeout(), GatewayTimeout()),
        Model(FILL, InvalidResponse()),
        Model(FILL, {**FACTS, "salary": "100"}),
    ],
)
def test_without_a_valid_model_answer_the_form_is_offered(model: Qwen | None) -> None:
    reply = ask(NEED, Axum([row(A, "Backend Developer")]), model)
    assert "Nothing was filled in" in reply.message
    assert [link.href for link in reply.links] == ["/workspace?view=new-request"]
    assert not reply.blocks


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("We need to change the date of my draft", "prepare changes"),
        ("Change the Account Manager date", "prepare changes"),
        ("Create a new request for two drivers", "Enter them in the form"),
        ("Nous cherchons deux chauffeurs", "Enter them in the form"),
        ("Status of my requests", "You can open 1 staffing request"),
        ("Write a job posting for the account manager", "can’t write a job posting"),
        ("Quels canaux de sourcing choisir ?", "can’t write a job posting"),
    ],
)
def test_routing_without_the_model(text: str, expected: str) -> None:
    assert expected in ask(text, Axum([row(A, "Account Manager")])).message


def test_postings_are_declined_even_beside_a_valid_need() -> None:
    text = NEED + " Then write the job posting."
    reply = ask(text, Axum([]), Model(FILL, FACTS))
    assert reply.blocks and "can’t write a job posting" in reply.message
    reply = ask("Draft the job ad", Axum([]), Model({"skill": "none"}))
    assert "The recruiter does both in the workspace" in reply.message


def test_other_roles_cannot_fill_a_request() -> None:
    axum = Axum([])
    for model in (None, Model(FILL)):
        reply = ask(NEED, axum, model, "hr")
        assert not reply.blocks
        assert "can’t do that" in reply.message
    reply = ask(NEED, axum, None, "hr", "fill:")
    assert "can’t do that" in reply.message
