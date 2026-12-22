"""Local CV import preview. Never print or save CV text, PDF metadata or file names."""

import argparse
import csv
import hashlib
import json
import multiprocessing
import os
import re
import stat
import sys
import zipfile
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from contextlib import closing
from multiprocessing.connection import Connection
from pathlib import Path
from typing import Any, Literal

import pymupdf
from pydantic import BaseModel, Field, ValidationError

SOURCE_ID = r"CV-[0-9]{4,}"
MAX_FILES = 10_000
MAX_BYTES = 50 * 1024 * 1024
PARSE_SECONDS = 60.0

OK, PROBLEMS, FAILED, HELD = 0, 1, 2, 3

Status = Literal["readable", "no_text", "unreadable"]
Reason = Literal[
    "ok",
    "repaired",
    "some_pages_without_text",
    "no_extractable_text",
    "not_a_pdf",
    "invalid_pdf",
    "password_protected",
    "no_pages",
    "page_failed",
    "parser_crashed",
    "parser_timeout",
    "too_large",
    "read_failed",
    "duplicate_source_id",
]
Read = Callable[[], bytes]


class InventoryError(Exception):
    """The scan cannot run. Messages must not contain file names or CV content."""


class Inspection(BaseModel, extra="forbid"):
    pages: int | None = None
    status: Status = "unreadable"
    reason: Reason


class Source(Inspection):
    source_id: str = Field(pattern=f"^{SOURCE_ID}$")
    sha256: str | None = Field(default=None, pattern="^[0-9a-f]{64}$")


class Manifest(BaseModel, extra="forbid"):
    schema_version: Literal[1] = 1
    sources: list[Source]

    def by_id(self) -> dict[str, Source]:
        return {source.source_id: source for source in self.sources}


class Assignment(BaseModel, extra="forbid"):
    source_id: str = Field(pattern=f"^{SOURCE_ID}$")
    opening: str = Field(pattern="^[a-z0-9][a-z0-9-]{0,63}$")
    profile_version: int = Field(ge=1)


def inspect_pdf(data: bytes) -> Inspection:
    if b"%PDF-" not in data[:1024]:
        return Inspection(reason="not_a_pdf")
    try:
        document = pymupdf.open(stream=data, filetype="pdf")
    except Exception:  # noqa: BLE001 - MuPDF errors share no narrower type
        return Inspection(reason="invalid_pdf")
    with document:
        if document.needs_pass:
            return Inspection(reason="password_protected")
        pages = None
        try:
            pages = document.page_count
            texts = [
                any(map(str.isalnum, document[number].get_text()))
                for number in range(pages)
            ]
        except Exception:  # noqa: BLE001 - as above
            return Inspection(pages=pages, reason="page_failed")
        if not pages:
            return Inspection(pages=0, reason="no_pages")
        if not any(texts):
            return Inspection(
                pages=pages, status="no_text", reason="no_extractable_text"
            )
        reason: Reason = "ok"
        if not all(texts):
            reason = "some_pages_without_text"
        elif document.is_repaired:
            reason = "repaired"
        return Inspection(pages=pages, status="readable", reason=reason)


def serve(connection: Connection) -> None:
    # MuPDF diagnostics can quote document content.
    pymupdf.TOOLS.mupdf_display_errors(False)
    pymupdf.TOOLS.mupdf_display_warnings(False)
    while True:
        try:
            data = connection.recv_bytes()
        except EOFError:
            return
        connection.send_bytes(inspect_pdf(data).model_dump_json().encode())


class Parser:
    """Parse untrusted PDFs in a child process, replaced after a crash or a hang."""

    def __init__(self) -> None:
        # The connection type differs between Windows and Linux.
        self.child: tuple[multiprocessing.process.BaseProcess, Any] | None = None

    def close(self) -> None:
        if self.child:
            process, connection = self.child
            self.child = None
            connection.close()
            process.kill()
            process.join()

    def inspect(self, data: bytes) -> Inspection:
        if not self.child:
            context = multiprocessing.get_context("spawn")
            parent, child = context.Pipe()
            process = context.Process(target=serve, args=(child,), daemon=True)
            process.start()
            child.close()
            self.child = process, parent
        _, connection = self.child
        reason: Reason = "parser_crashed"
        try:
            connection.send_bytes(data)
            if connection.poll(PARSE_SECONDS):
                return Inspection.model_validate_json(connection.recv_bytes())
            reason = "parser_timeout"
        except (EOFError, OSError, ValidationError):
            pass
        self.close()
        return Inspection(reason=reason)


def folder_files(folder: Path) -> Iterator[tuple[str, Read | None]]:
    def fail(error: OSError) -> None:
        raise error

    def reader(path: Path) -> Read:
        def read() -> bytes:
            with path.open("rb") as file:
                return file.read(MAX_BYTES + 1)

        return read

    for root, _, names in os.walk(folder, onerror=fail):
        for name in names:
            path = Path(root, name)
            regular = stat.S_ISREG(path.lstat().st_mode)
            yield name, reader(path) if regular else None


def zip_files(archive: zipfile.ZipFile) -> Iterator[tuple[str, Read | None]]:
    def reader(member: zipfile.ZipInfo) -> Read:
        def read() -> bytes:
            # Bounded by bytes produced. The declared size is untrusted.
            with archive.open(member) as file:
                return file.read(MAX_BYTES + 1)

        return read

    for member in archive.infolist():
        if not member.is_dir():
            yield member.filename.rsplit("/", 1)[-1], reader(member)


def scan_files(files: Iterable[tuple[str, Read | None]]) -> tuple[Manifest, int]:
    """Return the manifest and the number of files that are not named like a source."""
    found: dict[str, list[Read]] = {}
    unexpected = 0
    for count, (name, read) in enumerate(files, 1):
        if count > MAX_FILES:
            raise InventoryError(f"The source holds more than {MAX_FILES} files.")
        match = re.fullmatch(rf"({SOURCE_ID})\.pdf", name, re.IGNORECASE)
        if match and read:
            found.setdefault(match[1].upper(), []).append(read)
        else:
            unexpected += 1

    sources = []
    with closing(Parser()) as parser:
        for source_id, reads in sorted(found.items()):
            digest = None
            if len(reads) > 1:
                result = Inspection(reason="duplicate_source_id")
            else:
                try:
                    data = reads[0]()
                except Exception:  # noqa: BLE001 - corrupt members raise many types
                    result = Inspection(reason="read_failed")
                else:
                    if len(data) > MAX_BYTES:
                        result = Inspection(reason="too_large")
                    else:
                        digest = hashlib.sha256(data).hexdigest()
                        result = parser.inspect(data)
            sources.append(
                Source(source_id=source_id, sha256=digest, **result.model_dump())
            )
    return Manifest(sources=sources), unexpected


def scan(source: Path) -> tuple[Manifest, int]:
    try:
        if source.is_dir():
            return scan_files(folder_files(source))
        with zipfile.ZipFile(source) as archive:
            return scan_files(zip_files(archive))
    except (OSError, zipfile.BadZipFile, NotImplementedError, ValueError) as error:
        raise InventoryError("Cannot read the source folder or ZIP.") from error


def load_manifest(path: Path) -> Manifest | None:
    try:
        manifest = Manifest.model_validate_json(path.read_bytes())
    except FileNotFoundError:
        return None
    except (OSError, ValidationError) as error:
        raise InventoryError(
            "The baseline manifest is unreadable or invalid. It was not replaced."
        ) from error
    if len(manifest.by_id()) != len(manifest.sources):
        raise InventoryError("The baseline manifest repeats a source ID.")
    return manifest


def save_manifest(path: Path, manifest: Manifest) -> None:
    content = json.dumps(manifest.model_dump(), indent=2, sort_keys=True) + "\n"
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_bytes(content.encode())
    temporary.replace(path)


def load_mapping(path: Path) -> tuple[list[Assignment], list[int]]:
    """Return valid assignments and the line numbers of invalid entries."""
    columns = list(Assignment.model_fields)
    assignments, invalid = [], []
    try:
        with path.open(encoding="utf-8-sig", newline="") as file:
            rows = csv.reader(file, strict=True)
            if next(rows, None) != columns:
                raise InventoryError(f"The mapping header must be {','.join(columns)}.")
            for row in rows:
                if not row:
                    continue
                try:
                    values = dict(zip(columns, row, strict=True))
                    assignments.append(Assignment.model_validate(values))
                except ValueError:
                    invalid.append(rows.line_num)
    except (OSError, UnicodeDecodeError, csv.Error) as error:
        raise InventoryError("Cannot read the mapping as UTF-8 CSV.") from error
    return assignments, invalid


def report(label: str, items: Iterable[object]) -> bool:
    found = [str(item) for item in items]
    print(f"{label}: {len(found)}{' | ' + ', '.join(found) if found else ''}")
    return bool(found)


def report_sources(manifest: Manifest, unexpected: int) -> bool:
    print(f"Sources: {len(manifest.sources)}")
    pages = sum(source.pages or 0 for source in manifest.sources)
    print(f"Pages: {pages}")
    reasons: dict[tuple[str, str], list[str]] = {}
    for source in manifest.sources:
        key = source.status, source.reason
        reasons.setdefault(key, []).append(source.source_id)
    for (status, reason), ids in sorted(reasons.items()):
        if reason == "ok":
            print(f"{status} ({reason}): {len(ids)}")
        else:
            report(f"{status} ({reason})", ids)

    copies: dict[str, list[str]] = {}
    for source in manifest.sources:
        if source.sha256:
            copies.setdefault(source.sha256, []).append(source.source_id)
    report("Identical files", ["=".join(ids) for ids in copies.values() if ids[1:]])
    print(f"Unexpected files, not named CV-0001.pdf: {unexpected}")
    return (
        not manifest.sources
        or unexpected > 0
        or any(source.status != "readable" for source in manifest.sources)
    )


def report_mapping(path: Path, manifest: Manifest) -> bool:
    assignments, invalid = load_mapping(path)
    counts = Counter(assignment.source_id for assignment in assignments)
    documents = manifest.by_id().keys()
    print(f"Mapped sources: {len(counts)}")
    problems = [
        report("Mapped without a document", sorted(counts.keys() - documents)),
        report("Documents without a mapping", sorted(documents - counts.keys())),
        report("Duplicate assignments", sorted(i for i, n in counts.items() if n > 1)),
        report("Invalid mapping lines", invalid),
    ]
    return any(problems)


def update_baseline(output: Path, manifest: Manifest, accept: bool) -> bool:
    """Save the manifest. Return True if it was held for review instead."""
    baseline, pending = output / "manifest.json", output / "manifest.pending.json"
    previous = load_manifest(baseline)
    if previous:
        old, new = previous.by_id(), manifest.by_id()
        shared = sorted(old.keys() & new.keys())
        changed = [i for i in shared if old[i].sha256 != new[i].sha256]
        # Same bytes, other result: usually a different PyMuPDF version.
        reclassified = [i for i in shared if old[i] != new[i] and i not in changed]
        missing = sorted(old.keys() - new.keys())
        report("Added", sorted(new.keys() - old.keys()))
        report("Missing", missing)
        report("Changed", changed)
        report("Reclassified", reclassified)
        print(f"Unchanged: {len(shared) - len(changed) - len(reclassified)}")
        if (missing or changed or reclassified) and not accept:
            save_manifest(pending, manifest)
            print("Baseline kept. Review manifest.pending.json, then --accept-changes.")
            return True
    save_manifest(baseline, manifest)
    pending.unlink(missing_ok=True)
    print("Baseline updated." if previous else "Baseline created.")
    return False


def main(args: list[str]) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog="Exit codes: 0 clean, 1 source or mapping problems, "
        "2 could not run, 3 baseline kept because sources differ.",
    )
    parser.add_argument("source", type=Path, help="folder or ZIP of CV-0001.pdf files")
    parser.add_argument("output", type=Path, help="private folder for the manifest")
    parser.add_argument("--mapping", type=Path, help="CSV of source to opening")
    parser.add_argument(
        "--accept-changes",
        action="store_true",
        help="replace the baseline even if sources are missing or changed",
    )
    options = parser.parse_args(args)
    try:
        if options.output.resolve().is_relative_to(options.source.resolve()):
            raise InventoryError("Choose an output folder outside the source.")
        manifest, unexpected = scan(options.source)
        problems = report_sources(manifest, unexpected)
        if options.mapping:
            problems |= report_mapping(options.mapping, manifest)
        try:
            options.output.mkdir(parents=True, exist_ok=True)
            held = update_baseline(options.output, manifest, options.accept_changes)
        except OSError as error:
            raise InventoryError("Cannot write to the output folder.") from error
    except InventoryError as error:
        print(error, file=sys.stderr)
        return FAILED
    return HELD if held else PROBLEMS if problems else OK


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
