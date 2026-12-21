import json
import os
import zipfile
from pathlib import Path

import pymupdf
import pytest

import inventory
from inventory import main

SECRET = "Synthetic private sentence"


def pdf(*pages: str, password: str = "") -> bytes:
    with pymupdf.open() as document:
        for text in pages:
            document.new_page().insert_text((72, 72), text)
        document.set_metadata({"author": SECRET})
        options = (
            {"encryption": 5, "user_pw": password}  # AES-256
            if password
            else {}
        )
        data: bytes = document.tobytes(**options)
        return data


@pytest.fixture
def cvs(tmp_path: Path) -> Path:
    folder = tmp_path / "cvs"
    folder.mkdir()
    for number in (1, 2, 3):
        (folder / f"CV-000{number}.pdf").write_bytes(pdf(f"{SECRET} {number}"))
    return folder


def entries(output: Path, name: str = "manifest.json") -> dict[str, dict[str, object]]:
    data = json.loads((output / name).read_text())
    return {source["source_id"]: source for source in data["sources"]}


def test_statuses_and_privacy(
    cvs: Path, tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    (cvs / "CV-0002.pdf").write_bytes(b"%PDF-1.7\nbroken " + SECRET.encode())
    (cvs / "CV-0004.pdf").write_bytes(pdf("", ""))
    (cvs / "CV-0005.pdf").write_bytes(pdf(SECRET, password="synthetic"))
    (cvs / "CV-0006.pdf").write_bytes(b"plain text")
    (cvs / "CV-0007.pdf").write_bytes(pdf(SECRET, ""))
    (cvs / "Private Name.pdf").write_bytes(pdf(SECRET))
    output = tmp_path / "out"
    assert main([str(cvs), str(output)]) == inventory.PROBLEMS
    found = entries(output)
    assert {i: (s["status"], s["pages"], s["reason"]) for i, s in found.items()} == {
        "CV-0001": ("readable", 1, "ok"),
        "CV-0002": ("unreadable", None, "invalid_pdf"),
        "CV-0003": ("readable", 1, "ok"),
        "CV-0004": ("no_text", 2, "no_extractable_text"),
        "CV-0005": ("unreadable", None, "password_protected"),
        "CV-0006": ("unreadable", None, "not_a_pdf"),
        "CV-0007": ("readable", 2, "some_pages_without_text"),
    }
    assert all(len(str(source["sha256"])) == 64 for source in found.values())
    printed = capfd.readouterr()
    assert "unreadable (invalid_pdf): 1 | CV-0002" in printed.out
    assert "Unexpected files, not named CV-0001.pdf: 1" in printed.out
    saved = (output / "manifest.json").read_text()
    for text in (printed.out, printed.err, saved):
        assert SECRET not in text and "Private Name" not in text
        assert str(tmp_path) not in text


def test_folder_and_zip_give_identical_manifests(cvs: Path, tmp_path: Path) -> None:
    archive = tmp_path / "cvs.zip"
    with zipfile.ZipFile(archive, "w") as file:
        for path in sorted(cvs.iterdir(), reverse=True):
            file.write(path, f"nested/../{path.name}")
    original = archive.read_bytes()
    output, other = tmp_path / "out", tmp_path / "other"
    manifests = []
    for source, target in ((cvs, output), (cvs, output), (archive, other)):
        assert main([str(source), str(target)]) == inventory.OK
        manifests.append((target / "manifest.json").read_bytes())
    assert manifests[0] == manifests[1] == manifests[2]
    assert archive.read_bytes() == original
    assert [path.name for path in other.iterdir()] == ["manifest.json"]


def test_zip_isolates_bad_members(
    cvs: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(inventory, "MAX_BYTES", 100_000)
    archive = tmp_path / "cvs.zip"
    marker = b"synthetic-corrupt-member"
    with zipfile.ZipFile(archive, "w") as file:
        file.write(cvs / "CV-0001.pdf", "CV-0001.pdf")
        file.writestr("CV-0002.pdf", marker)
        file.writestr("CV-0003.pdf", bytes(200_000), zipfile.ZIP_DEFLATED)
        file.write(cvs / "CV-0002.pdf", "a/CV-0004.pdf")
        file.write(cvs / "CV-0003.pdf", "b/CV-0004.pdf")
    archive.write_bytes(archive.read_bytes().replace(marker, marker.upper()))
    output = tmp_path / "out"
    assert main([str(archive), str(output)]) == inventory.PROBLEMS
    assert {i: s["reason"] for i, s in entries(output).items()} == {
        "CV-0001": "ok",
        "CV-0002": "read_failed",
        "CV-0003": "too_large",
        "CV-0004": "duplicate_source_id",
    }


def test_parser_crash_and_hang_do_not_stop_the_scan(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    parser = inventory.Parser()
    try:
        assert parser.inspect(pdf("One")).reason == "ok"
        assert parser.child
        parser.child[0].kill()
        parser.child[0].join()
        assert parser.inspect(pdf("Two")).reason == "parser_crashed"
        monkeypatch.setattr(inventory, "PARSE_SECONDS", 0)
        assert parser.inspect(pdf("Three")).reason == "parser_timeout"
        monkeypatch.undo()
        assert parser.inspect(pdf("Four")).reason == "ok"
    finally:
        parser.close()


def test_differences_hold_the_baseline(
    cvs: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    output = tmp_path / "out"
    assert main([str(cvs), str(output)]) == inventory.OK
    (cvs / "CV-0004.pdf").write_bytes(pdf("Added"))
    assert main([str(cvs), str(output)]) == inventory.OK
    assert "Added: 1 | CV-0004" in capsys.readouterr().out
    baseline = (output / "manifest.json").read_bytes()

    (cvs / "CV-0001.pdf").unlink()
    (cvs / "CV-0002.pdf").write_bytes(pdf("Changed"))
    for _ in range(2):
        assert main([str(cvs), str(output)]) == inventory.HELD
        printed = capsys.readouterr().out
        assert "Missing: 1 | CV-0001" in printed
        assert "Changed: 1 | CV-0002" in printed
        assert "Unchanged: 2" in printed
        assert (output / "manifest.json").read_bytes() == baseline
    pending = (output / "manifest.pending.json").read_bytes()

    assert main([str(cvs), str(output), "--accept-changes"]) == inventory.OK
    assert (output / "manifest.json").read_bytes() == pending
    assert not (output / "manifest.pending.json").exists()


def test_new_result_for_same_bytes_holds_the_baseline(
    cvs: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    output = tmp_path / "out"
    main([str(cvs), str(output)])
    path = output / "manifest.json"
    path.write_text(path.read_text().replace('"pages": 1', '"pages": 2', 1))
    assert main([str(cvs), str(output)]) == inventory.HELD
    assert "Reclassified: 1 | CV-0001" in capsys.readouterr().out


def test_mapping_problems(
    cvs: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    mapping = tmp_path / "mapping.csv"
    output = tmp_path / "out"
    header = "source_id,opening,profile_version\n"
    command = [str(cvs), str(output), "--mapping", str(mapping)]
    mapping.write_text(
        header + "".join(f"CV-000{n},synthetic-role,1\n" for n in (1, 2, 3)),
        encoding="utf-8-sig",
    )
    assert main(command) == inventory.OK
    baseline = (output / "manifest.json").read_bytes()
    capsys.readouterr()

    mapping.write_text(
        header
        + "CV-0001,synthetic-role,1\n"
        + "CV-0001,other-role,2\n"
        + "CV-0009,synthetic-role,1\n"
        + "CV-0002,synthetic-role,0\n"
        + "Private Name,synthetic-role,1\n"
        + "CV-0002,synthetic-role\n"
    )
    assert main(command) == inventory.PROBLEMS
    printed = capsys.readouterr().out
    assert "Mapped without a document: 1 | CV-0009" in printed
    assert "Documents without a mapping: 2 | CV-0002, CV-0003" in printed
    assert "Duplicate assignments: 1 | CV-0001" in printed
    assert "Invalid mapping lines: 3 | 5, 6, 7" in printed
    assert "Private Name" not in printed
    assert (output / "manifest.json").read_bytes() == baseline


def test_unusable_inputs_leave_the_baseline_alone(cvs: Path, tmp_path: Path) -> None:
    output = tmp_path / "out"
    broken = tmp_path / "broken.zip"
    broken.write_bytes(b"not a zip")
    assert main([str(tmp_path / "absent"), str(output)]) == inventory.FAILED
    assert main([str(broken), str(output)]) == inventory.FAILED
    assert main([str(cvs), str(cvs / "out")]) == inventory.FAILED
    assert not output.exists() and not (cvs / "out").exists()

    mapping = tmp_path / "mapping.csv"
    mapping.write_text("wrong,header\n")
    command = [str(cvs), str(output)]
    assert main([*command, "--mapping", str(mapping)]) == inventory.FAILED
    assert not output.exists()

    output.mkdir()
    (output / "manifest.json").write_text("{}")
    assert main([*command, "--accept-changes"]) == inventory.FAILED
    assert (output / "manifest.json").read_text() == "{}"


def test_folder_links_are_not_followed(cvs: Path, tmp_path: Path) -> None:
    outside = tmp_path / "outside.pdf"
    outside.write_bytes(pdf("Outside"))
    try:
        os.symlink(outside, cvs / "CV-0008.pdf")
    except OSError:
        pytest.skip("This account cannot create symbolic links.")
    output = tmp_path / "out"
    assert main([str(cvs), str(output)]) == inventory.PROBLEMS
    assert "CV-0008" not in entries(output)
