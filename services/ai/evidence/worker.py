"""Extracts and embeds CVs for `doxa-api index`, one PDF at a time.

Started by Axum's index command with standard input and output as pipes. Each
request is an 8-byte big-endian length and the PDF bytes; a zero length ends the
session. Each reply is one JSON line. The first line names the pipeline. Nothing
is written to disk, and errors never quote document content.
"""

import argparse
import json
import sys
from typing import BinaryIO

import pymupdf

from evidence.embed import Embedder, load
from evidence.extract import VERSION, Extracted, extract

MAX_BYTES = 50 * 1024 * 1024


def pipeline(embedder: Embedder) -> str:
    return f"{VERSION}/{embedder.name}"


def reply(document: Extracted, embedder: Embedder) -> bytes:
    passages = [p.model_dump() for p in document.passages]
    if passages:
        vectors = embedder.embed([p["content"] for p in passages])
        for passage, vector in zip(passages, vectors, strict=True):
            passage["embedding"] = [round(v, 6) for v in vector]
    body = {"status": document.status, "withheld": document.withheld}
    return (json.dumps({**body, "passages": passages}) + "\n").encode()


def read_exactly(source: BinaryIO, size: int) -> bytes | None:
    data = b""
    while len(data) < size:
        chunk = source.read(size - len(data))
        if not chunk:
            return None
        data += chunk
    return data


def serve(source: BinaryIO, sink: BinaryIO, embedder: Embedder) -> None:
    sink.write((json.dumps({"pipeline": pipeline(embedder)}) + "\n").encode())
    sink.flush()
    while True:
        header = read_exactly(source, 8)
        size = int.from_bytes(header) if header else 0
        if not size or size > MAX_BYTES:
            return
        data = read_exactly(source, size)
        if data is None:
            return
        try:
            line = reply(extract(data), embedder)
        except Exception:  # noqa: BLE001 - report a failure, never its content
            line = reply(Extracted(status="failed"), embedder)
        sink.write(line)
        sink.flush()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--embedder", choices=["hash-1", "bge-m3"], default="hash-1")
    options = parser.parse_args()
    # MuPDF diagnostics can quote document content.
    pymupdf.TOOLS.mupdf_display_errors(False)
    pymupdf.TOOLS.mupdf_display_warnings(False)
    embedder = load(options.embedder)
    assert embedder
    serve(sys.stdin.buffer, sys.stdout.buffer, embedder)


if __name__ == "__main__":
    main()
