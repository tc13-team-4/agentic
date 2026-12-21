# Private application documents in PostgreSQL

Accepted for [B05](https://github.com/tc13-team-4/agentic/issues/18).

- Store each application document's bytes once in `doxa.document_files`, keyed by SHA-256. The table has no grants for `anon` or `authenticated`, so PostgREST and the browser cannot read it. Only Axum reads it, through its own database role.
- This works the same locally, in CI and in the hosted Supabase project, without Storage. The supplied archive is about 24 MB, and each file is limited to 50 MB. If volume grows, move the bytes to a private Supabase Storage bucket read with the service key by Axum only. Keep the table's SHA-256 as the object key, so application and document records do not change.
- Serve a document only through `GET /v1/applications/{application}/documents/{document}`. Every request checks identity, role, campaign scope and, for assessors, an active assignment, or for a manager an open question about that application addressed to them ([F06](https://github.com/tc13-team-4/agentic/issues/23)), in the same statement that reads the file. Deny with 403 or 404 and no content. Responses are `private, no-store`. There are no public or signed URLs, so a saved link stops working once access ends. Copies already downloaded cannot be recalled.
- Record each opening in the audit log with the source ID and document kind, never contents, file metadata or names.
- Stored files and document records are immutable. A changed checksum on re-import is reported and leaves the stored file in place.
- Load existing applications with the `doxa-api import` command, not a web upload. It writes through the same audit rules as the API and resolves openings only through an explicit `--opening slug=REFERENCE` configuration.
