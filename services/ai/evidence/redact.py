"""Remove personal details before text is embedded, indexed or quoted.

Lines that carry identity facts are dropped. Contacts and the candidate's name
are replaced by placeholders. A passage that still looks personal afterwards is
withheld for review rather than indexed. Change VERSION with any rule change, so
`doxa-api index` rebuilds every CV even when its file is unchanged.
"""

import re

from evidence.text import fold

VERSION = "r1"

# Labels of identity facts, matched on folded text at the start of a line or
# before a colon. The whole line is dropped.
LABELS = (
    r"nom|prenoms?|name|first name|last name|surname|"
    r"nee? le|nee? a|date (?:et lieu )?de naissance|lieu de naissance|date of birth|"
    r"birth ?date|born|dob|age|nationalite|nationality|citizenship|"
    r"adresse|address|domicile|residence|situation familiale|etat civil|"
    r"marital status|sexe|gender|permis(?: de conduire)?|driving licen[cs]e|"
    r"passeport|passport|cin|nin|carte d.identite|id card|national id|"
    r"(?:numero de )?securite sociale|social security|ssn|"
    r"e-?mail|courriel|mail|tel|telephone|phone|mobile|portable|gsm|whatsapp|"
    r"linkedin|github|site web|website|portfolio|skype"
)
LABELED = re.compile(rf"^\W*(?:{LABELS})\b|\b(?:{LABELS})\s*[:：]")
STREET = re.compile(
    r"\b\d{1,4}\s*,?\s*(?:bis\s+|ter\s+)?(?:rue|avenue|av|boulevard|bd|chemin|"
    r"impasse|allee|place|cite|lotissement|lot|route|quai|street|st|road|rd|lane|"
    r"drive|dr)\b",
)
POSTCODE_CITY = re.compile(r"\b\d{5}\s+[A-ZÀ-Ý][a-zà-ÿ]+")
EMAIL = re.compile(r"[\w.+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+")
LINK = re.compile(
    r"\b(?:https?://|www\.)\S+|\b(?:linkedin|github|gitlab|behance|twitter|x|"
    r"facebook|instagram)\.com\S*|\b[\w-]+\.(?:com|fr|dz|io|net|org|me|dev)/\S*",
    re.IGNORECASE,
)
PHONE = re.compile(r"(?:\+|\b00)?\d[\d\s().-]{6,}\d")
WORD = re.compile(r"\w+(?:[-']\w+)*")

# A large line at the top of page 1 is usually the name, unless it is one of these.
NOT_NAMES = frozenset(
    [
        "curriculum",
        "vitae",
        "cv",
        "resume",
        "profil",
        "profile",
        "data",
        "analyst",
        "analyste",
        "engineer",
        "ingenieur",
        "developer",
        "developpeur",
        "consultant",
        "manager",
        "chef",
        "de",
        "projet",
        "business",
        "intelligence",
        "scientist",
        "junior",
        "senior",
        "stagiaire",
        "etudiant",
        "student",
        "master",
        "licence",
        "bi",
        "power",
        "the",
        "and",
        "et",
    ]
)


def phones(text: str) -> str:
    """Nine digits or more, so date ranges such as 2019 - 2021 stay."""

    def replace(match: re.Match[str]) -> str:
        groups = re.findall(r"\d+", match[0])
        years = all(len(g) == 4 and 1950 <= int(g) <= 2039 for g in groups)
        digits = sum(map(len, groups))
        return "[phone]" if digits >= 9 and not years else match[0]

    return PHONE.sub(replace, text)


def name_tokens(line: str) -> set[str]:
    tokens = {fold(token) for token in WORD.findall(line)}
    if not tokens or len(tokens) > 5 or any(t.isdigit() for t in tokens):
        return set()
    if tokens <= NOT_NAMES:
        return set()
    return {t for t in tokens if len(t) > 1 and t not in NOT_NAMES}


def identity_line(text: str) -> bool:
    """A line that states an identity fact, whatever else it says."""
    folded = fold(text)
    return bool(
        LABELED.search(folded) or STREET.search(folded) or POSTCODE_CITY.search(text)
    )


def redact(text: str, names: set[str]) -> str:
    text = EMAIL.sub("[email]", text)
    text = LINK.sub("[link]", text)
    text = phones(text)
    if names:
        text = WORD.sub(
            lambda m: "[name]" if fold(m[0]) in names else m[0],
            text,
        )
    return text


def leaks(text: str, names: set[str]) -> bool:
    """True if redaction cannot be trusted for this passage."""
    if "@" in text or re.search(r"https?:|www\.", text, re.IGNORECASE):
        return True
    return any(fold(t) in names for t in WORD.findall(text))
