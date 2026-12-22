"""Embedders behind one interface. Both give 1024 unit-length values.

`bge-m3` is the real multilingual model, run locally from the Hugging Face cache
and never downloaded at run time. `hash-1` is a small deterministic stand-in for
CI and fast tests: it matches shared words only, not meaning or languages.
"""

import hashlib
import math
import os
from collections.abc import Sequence
from itertools import pairwise
from typing import Any, Protocol

from evidence.text import words

DIMENSIONS = 1024
BATCH = 8


class Embedder(Protocol):
    name: str

    def embed(self, texts: Sequence[str]) -> list[list[float]]: ...


def unit(values: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in values))
    return [v / norm for v in values] if norm else values


class HashEmbedder:
    name = "hash-1"

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        vectors = []
        for text in texts:
            values = [0.0] * DIMENSIONS
            tokens = words(text)
            for token in tokens + [a + " " + b for a, b in pairwise(tokens)]:
                digest = hashlib.blake2b(token.encode(), digest_size=4).digest()
                index = int.from_bytes(digest[:2]) % DIMENSIONS
                values[index] += 1.0 if digest[2] & 1 else -1.0
            vectors.append(unit(values))
        return vectors


class BgeM3:
    """Dense BGE-M3 vectors: the normalized first token, as the model card says."""

    name = "bge-m3"

    def __init__(self) -> None:
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
        import torch  # type: ignore[import-not-found, unused-ignore]
        from transformers import (  # type: ignore[import-not-found, unused-ignore]
            AutoModel,
            AutoTokenizer,
        )

        torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))
        self.torch: Any = torch
        self.tokenizer: Any = AutoTokenizer.from_pretrained(
            "BAAI/bge-m3", local_files_only=True
        )
        # bfloat16 halves memory, about 1.1 GB, for machines short of RAM.
        dtype = getattr(torch, os.getenv("DOXA_BGE_DTYPE", "float32"))
        self.model: Any = AutoModel.from_pretrained(
            "BAAI/bge-m3", local_files_only=True, dtype=dtype
        ).eval()

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        with self.torch.inference_mode():
            for start in range(0, len(texts), BATCH):
                batch = self.tokenizer(
                    list(texts[start : start + BATCH]),
                    padding=True,
                    truncation=True,
                    max_length=512,
                    return_tensors="pt",
                )
                first = self.model(**batch).last_hidden_state[:, 0].float()
                first = self.torch.nn.functional.normalize(first, dim=-1)
                vectors.extend(first.tolist())
        return vectors


def load(name: str | None = None) -> Embedder | None:
    """`DOXA_EMBEDDER`: hash-1 (default), bge-m3, or off for keywords only."""
    name = name or os.getenv("DOXA_EMBEDDER", "hash-1")
    if name == "off":
        return None
    if name == "bge-m3":
        return BgeM3()
    if name == "hash-1":
        return HashEmbedder()
    raise ValueError("DOXA_EMBEDDER must be hash-1, bge-m3 or off.")
