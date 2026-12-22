"""Text normalization shared by indexing and search. Axum folds the same way."""

import re
import unicodedata

WORD = re.compile(r"[a-z0-9+#]+(?:\.[a-z0-9]+)*")


def fold(text: str) -> str:
    """Lower case without accents, ligatures expanded, spaces collapsed."""
    text = text.lower().replace("œ", "oe").replace("æ", "ae")
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return " ".join(text.split())


def words(text: str) -> list[str]:
    return WORD.findall(fold(text))
