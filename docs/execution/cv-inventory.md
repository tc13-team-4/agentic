# CV inventory

A local preview of the CV archive for [A02](https://github.com/tc13-team-4/agentic/issues/4). It reads a folder or ZIP of PDFs named `CV-0001.pdf` and records a checksum, page count and extraction status for each. It never changes the originals, calls a model, or saves or prints CV text, PDF metadata or unexpected file names.

## Run

From `services/ai`, write to the ignored `private/` folder. Keep the archive, manifest and mapping out of Git. Outside `private/`, `.json` and `.csv` files are not ignored.

```sh
uv run python inventory.py /path/to/archive.zip ../../private/cv-inventory --mapping ../../private/cv-inventory/mapping.csv
```

`--mapping` is optional. Run the command again to compare the archive with the saved manifest.

| Exit code | Meaning |
|---|---|
| 0 | Every source is readable and nothing needs attention. |
| 1 | The manifest was saved, but some sources are unusable, some files have unexpected names, no source was found or the mapping has problems. |
| 2 | The scan could not run: bad arguments, an unreadable archive, mapping or baseline, or an output folder that cannot be written. The baseline is unchanged. |
| 3 | Sources are missing, changed or reclassified. The baseline is unchanged. Takes priority over 1. |

On exit code 3, the new scan is in `manifest.pending.json`. Check the listed source IDs, then repeat the command with `--accept-changes` to replace the baseline. Additions alone update the baseline. "Reclassified" means the bytes are the same but the result differs, usually after a PyMuPDF upgrade.

## Manifest

`manifest.json` lists sources in ID order. It has no timestamps or paths, so unchanged input gives an identical file.

```json
{
  "schema_version": 1,
  "sources": [
    { "source_id": "CV-0001", "sha256": "…", "pages": 2, "status": "readable", "reason": "ok" }
  ]
}
```

| Status | Reasons |
|---|---|
| `readable` | `ok`, `repaired` (MuPDF rebuilt a damaged file, so check it is complete), `some_pages_without_text` |
| `no_text` | `no_extractable_text`, probably a scan. OCR is not attempted. |
| `unreadable` | `not_a_pdf`, `invalid_pdf`, `password_protected`, `no_pages`, `page_failed`, `parser_crashed`, `parser_timeout` (60 seconds), `too_large` (over 50 MB), `read_failed`, `duplicate_source_id` |

`readable` means text was found. It does not guarantee correct reading order or complete extraction. `pages` is null when it could not be read. `sha256` is null for `too_large`, `read_failed` and `duplicate_source_id`.

## Mapping

The archive does not say which opening each CV belongs to. Record that in a separate UTF-8 CSV, with commas and this exact header:

```csv
source_id,opening,profile_version
CV-0001,synthetic-role,1
```

`opening` is a lowercase slug and `profile_version` is a whole number from 1. Each source has one assignment. The scan reports mapped IDs with no document, documents with no mapping, sources assigned more than once and the line numbers of invalid entries. It does not check that an opening exists.

### Demo assignment

The supplied archive is split between two synthetic openings, all under profile version 1:

| Sources | Opening |
|---|---|
| CV-0001 to CV-0350 | `data-analyst` |
| CV-0351 to CV-0400 | `account-manager` |

The split is by number only and says nothing about each CV's content. Recreate the private file from the repository root:

```sh
mkdir -p private/cv-inventory
{ echo source_id,opening,profile_version
  for i in $(seq 1 400); do
    [ "$i" -le 350 ] && opening=data-analyst || opening=account-manager
    printf 'CV-%04d,%s,1\n' "$i" "$opening"
  done; } > private/cv-inventory/mapping.csv
```

A scan of the supplied archive with this mapping reports 400 mapped sources, no unmapped documents, no duplicates and no invalid lines. A repeated scan exits with 0 and leaves the manifest unchanged.

## Reading the outputs in B05

1. Run the inventory and continue only on exit code 0, or on 1 after reviewing the reported problems. Never import from `manifest.pending.json`.
2. Join `manifest.json` and the mapping on `source_id`. Stop on duplicate or invalid assignments. Resolve each opening and profile version against the database.
3. Before storing a file, check that its SHA-256 matches the manifest. Read the PDF from the original archive.
4. Use `source_id`, opening and profile version to recognize an application that was already imported, and `sha256` to detect a changed file.
5. Show `no_text` and `unreadable` sources as incomplete documents.

## Import into campaigns

[B05](https://github.com/tc13-team-4/agentic/issues/18) files the inventoried sources as applications. The decision on storage is in [ADR 0002](../adr/0002-private-application-documents.md).

1. Launch one campaign per opening. The demo uses two: a Data Analyst campaign for `data-analyst` and an Account Manager campaign for `account-manager`, each with profile version 1 in use.
2. Name each campaign explicitly. Openings are never matched by title or CV content. From the repository root, with `DATABASE_URL` set to the target database:

```sh
cargo run --manifest-path services/api/Cargo.toml -- import \
  --archive /path/to/archive.zip \
  --manifest private/cv-inventory/manifest.json \
  --mapping private/cv-inventory/mapping.csv \
  --opening data-analyst=DA-2026-12-001 \
  --opening account-manager=AM-2026-12-002 \
  --actor <HR or recruiter account ID>
```

The command checks every input before writing. It stops with exit code 2 and creates nothing when the mapping is invalid or assigns a source twice, an opening has no configured or active campaign, a mapped profile version was never used by that campaign, or the actor is neither HR nor the recruiter of every campaign involved.

Each source gets one application under its campaign and profile version, with its CV. Running the command again creates nothing new. It prints counts and the IDs of sources that need attention, never file contents or metadata. Exit code 1 means some sources need attention:

| Report | Meaning |
|---|---|
| `incomplete` | The CV is missing, `unreadable` or `no_text`. The application exists and is flagged. |
| `missing_files` | Listed in the manifest but absent from the archive. |
| `checksum_mismatches` | The archive file differs from the manifest. Nothing is stored for it. |
| `changed` | Already imported, but the manifest now gives another checksum or status. The stored file is kept. Review it before replacing anything by hand. |
| `unmapped`, `not_in_manifest` | The manifest and mapping disagree. Nothing is created for those sources. |

Synthetic fixtures may add a fourth mapping column, `candidate_id`, naming an existing candidate account. The supplied archive carries no identities, so its mapping never uses it.
