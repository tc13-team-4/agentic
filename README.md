# Doxa Hire

A recruitment workspace with six roles. [B01](https://github.com/tc13-team-4/agentic/issues/2) covers authentication, account access and workspace navigation. Managers can save, reopen and [submit a staffing request](https://github.com/tc13-team-4/agentic/issues/8) under **My requests**. HR reads submitted requests in **Approval center**.

## Preview without credentials

With Node 24+ and pnpm 12.30.1, run `pnpm install --frozen-lockfile` and `pnpm --filter @doxa/web dev`. Open [the local manager preview](http://localhost:3000/preview) and choose **New request**. This development-only route uses a synthetic Sales manager and the same form as the authenticated workspace. It needs no environment file or backend.

Enter one role with a shared target date and requirements. Try two Account Manager vacancies in Oran and one in Tlemcen, with French and English required and CRM experience trainable. Back and Edit preserve your entries in memory. If you return to My requests, choose Resume preview to continue. Refreshing or leaving the page clears them. Saving and submission require sign-in.

Select **Ask Doxa** during the request or **Build with Doxa** on Evaluation grid. The local guide asks one question at a time. Use English entries, comma-separated skills, an exact date and locations such as `Oran 2, Tlemcen 1`. Accept or dismiss suggestions, edit criteria and expand a row to check each scoring level. Selecting **Review** shows any gaps. See the [guided staffing decision](docs/adr/0001-guided-staffing-preview.md).

With the dev server running, use `pnpm exec playwright install chromium` and `PREVIEW_ONLY=1 pnpm e2e staffing`. The full suite runs these scenarios through authenticated manager sign-in.

## Start locally

Install Node 24+, pnpm 12.30.1, stable Rust with Cargo, uv, Python 3.12+ and the Supabase CLI. Use a dedicated development project with email sign-in enabled and public registration disabled. Keep private CVs, extracted data and credentials outside source control.

1. Run `pnpm install --frozen-lockfile` and `cp .env.example .env`.
2. For hosted development, link the isolated project with `supabase link --project-ref YOUR_DEV_REF`. Check `supabase db push --dry-run` and apply the migrations with `supabase db push`. Fill in the project URL, publishable or legacy anon key and PostgreSQL connection string in `.env`. Use the direct or session pooler URL with TLS. The Auth project and database must match.
3. Alternatively, run `supabase start` with Docker. It applies the migrations and SQL seed on a clean instance. Use the URL, database URL and anon key from `supabase status`. To reset only the local demo database, run `supabase db reset` and repeat the account seed.
4. For a synthetic demo, set `DEMO_MODE=true`, generate a password with `openssl rand -hex 24`, and set `DEMO_PASSWORD`. Supply the project's legacy service role key as `SUPABASE_SERVICE_ROLE_KEY` for `pnpm seed`, then remove the key from the file. The seed creates six confirmed accounts through the Auth Admin API. Repeating it updates demo passwords. Never enable demo access on a project with real data.
5. Run `pnpm dev` and open [Doxa Hire](http://localhost:3000). Select a demo identity or use its email and the configured password. The email prefix is one of `manager`, `hr`, `recruiter`, `coordinator`, `assessor` or `candidate`, followed by `@demo.doxa.test`.

With demo mode disabled, provision an Auth account and link its UUID to a role in `doxa.accounts` through a trusted admin connection. Managers also require a department. The app has no public registration. The sign-in cookie expires with the access token. Sign in again after expiry.

## Tracking and preparation

Apply `20261221000500_preparations.sql` after the staffing review migration before deploying the API. Existing handoffs require no backfill.

Managers can filter **My requests** and open a dated history with counts by site. A request for clarification remains active. Private changes reach HR only on resubmission. Denial closes the request.

Approval pins both workspaces to one staffing revision. The first recruiter to save the posting owns it. The manager starts with a copy of the approved preliminary grid or a blank rubric. Each author can save independently, preview and submit. Essential skills require coverage. N/A is reserved for an assessor who cannot observe a skill. HR can read submitted work. Once both submissions are in, the package is ready for HR review. Launch authorization and publication remain out of scope.

Run `pnpm exec playwright test tests/e2e/handoff.spec.ts --workers=1` against the seeded application for both completion orders and denial. No Qwen credentials are needed.

## Internal inbox

Open **Inbox** to see work awaiting your role. Set `DOXA_INBOX_DELAY_MINUTES` on Axum to the number of minutes before an item shows a reminder (default 1440, zero for immediate reminders). This uses the original submission or review timestamp. Editing a private draft leaves that clock intact. A reminder marks the existing action and sends no external messages.

The visible inbox checks for changes every seven seconds on the server. The event stream signals the browser to reread authorized items on change. If streaming fails, the browser polls every 12 seconds and retries the stream. Other workspace pages refresh the sidebar count every 30 seconds. Background tabs pause until visible again.

## Optional connected guide

Only use synthetic data. In the isolated seeded demo above, set `QWEN_CHAT_URL` to the full HTTPS chat completions endpoint, `QWEN_MODEL` to the supplied model ID and `QWEN_API_KEY` to its server-side credential. Start with `pnpm dev` and sign in as the manager. Open **Ask Doxa** and change **Local guide** to **Qwen demo**. Sending shares the current staffing form and up to 12 recent messages. The standalone preview always stays local.

The launcher supplies a temporary private token to web and FastAPI and passes the provider credential only to FastAPI. The guide requests plain JSON and validates proposals before showing them for confirmation. On failure it switches back to local guidance and keeps the unsent reply. See the [ETIC capability matrix and opt-in diagnostic](docs/execution/qwen.md) for configuration, limits and verification status.

## Workspace assistant

In the seeded demo, managers, HR and the coordinator can open **Assistant** in the workspace header. It answers status questions from Axum records. A manager can also describe a change to an existing draft, check the before and after values and confirm it. The confirmation sends the content on the card straight to Axum, which checks the role, owner and version again and adds an audit event with the save. Submitting and deleting stay in the interface.

A manager can also describe a new hiring need, such as “We need two backend developers in Algiers next month, with Rust and PostgreSQL.” The model extracts the stated facts, and FastAPI drops any value that the manager's messages do not contain. The card asks for unclear dates, counts and skill categories. **Add to the form** puts the facts in the staffing form as unsaved entries. The manager's own entries stay, with each difference shown beside them. **Save draft** and **Submit to HR** remain separate actions in the form. The assistant does not write job postings or choose sourcing channels.

The coordinator can ask to plan a campaign's interviews, such as “Plan 45-minute interviews for the account manager from 5 to 9 January.” The model reads only the campaign, the duration and the dates, and the assistant asks for whatever is missing in one message. Axum chooses the assessors and times and explains them on the card. The coordinator can change a session, then confirms the whole plan. **Plan interviews** on the schedule page does the same without Qwen.

Status works without Qwen. With Qwen configured, the typed messages are sent to it, so use synthetic data only. Conversations stay in the browser tab. Skills are registered in `services/ai/assistant/registry.py` and their cards in `apps/web/app/workspace/assistant/blocks.tsx`. The launcher creates `DOXA_ASSISTANT_TOKEN` for web and FastAPI in demo mode.

## CV evidence search

On a campaign's applications page, HR and the campaign's recruiter can ask a question in English or French, such as “Which CVs mention Power BI and banking?”, about the whole campaign or the open application. Assessors can search only applications assigned to them now. Axum applies these rules in SQL before any passage is ranked. Results show:

- exact counts per keyword over every CV the user can open. Common business fields are counted in both languages, so “banking” also finds “bancaire”
- CVs that match the filters, apart from partial evidence and from passages that are only similar in wording
- cited passages marked as work experience, training, separate projects or declared skills

The question is read as filters the user can change, remove or clear: keywords, kinds of evidence, use in the same job or project, stage and profile version. They stay in the page URL and never change an application. Axum reads the question by rules. With Qwen configured, FastAPI also sends it the question, and Axum keeps only suggested keywords the question contains.

“In the same job or project” compares entries, which the indexer finds from dates and titles in each CV. An unclear layout is split rather than merged, so it can hide a combined use but should not invent one. **Run `doxa-api index` again after this update.** Until then, no CV shows a combined use.

Each citation opens the PDF at its page in the viewer, with a marker that shows the highlighted area and the passage. Axum checks access again for every opened citation.

Build or refresh the index after an import:

```sh
DATABASE_URL=... cargo run --manifest-path services/api/Cargo.toml -- index --python services/ai/.venv/Scripts/python.exe --embedder bge-m3
```

The Python worker extracts sections, pages and line boxes with PyMuPDF. It removes names, contacts and identity lines, then embeds the passages with BGE-M3 from the local Hugging Face cache (`HF_HUB_OFFLINE=1`; it needs `torch` and `transformers` in that environment, which `uv sync` does not install). It withholds any passage whose redaction it cannot verify. A new run skips CVs whose checksum and pipeline are unchanged. A change to the redaction rules rebuilds every CV. Passages and embeddings stay in the database. pgvector is used where it is installed, as in Supabase and CI. Elsewhere the same search falls back to an SQL cosine. `--embedder hash-1` is a small deterministic stand-in for tests.

FastAPI embeds the question with `DOXA_EMBEDDER` (`hash-1` by default, `bge-m3` to match a real index, `off` for keywords only). If FastAPI is down, the page falls back to Axum's keyword search. For the summary, FastAPI sends Qwen the question and at most six cited excerpts. These are redacted, already authorized, and carry no names, IDs or file data. Qwen returns a short summary with citations, and counts never come from the model. **To send Qwen nothing, set `DOXA_EVIDENCE_SUMMARY=off` for FastAPI.** Without Qwen, search still returns cited passages and says that the summary is unavailable.

### Retrieval benchmark

`services/ai/benchmark` holds synthetic CVs and labeled questions in English and French. One command imports, indexes and searches them, checks that callers without access get nothing, and writes [the report](docs/execution/retrieval-benchmark.md). Use a scratch database, since it adds campaigns:

```sh
TEST_DATABASE_URL=... DOXA_BENCHMARK_REPORT=docs/execution/retrieval-benchmark.md \
  cargo test --manifest-path services/api/Cargo.toml retrieval_benchmark -- --ignored --nocapture
```

CI runs it with `hash-1` and fails when results fall below the levels in `run.py`. The committed report used `DOXA_BENCHMARK_EMBEDDER=bge-m3`, which also measures search by meaning. Write labels from the CV text before running, and never change them to fit a result.

## Theme

The app follows the system theme until someone picks Light or Dark from the theme menu. The browser remembers the choice. Use the tokens in [theme.css](apps/web/app/theme.css) for new UI, with `--on-accent` for text on `--accent`. `tests/connected/theme.spec.ts` checks both themes against WCAG AA.

## Services

| Service | Run independently from the repository root                    | Check                                                                                           |
| ------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Next.js | `pnpm --filter @doxa/web dev`                                 | [Sign in](http://localhost:3000)                                                                |
| Axum    | `cargo run --manifest-path services/api/Cargo.toml`           | [Database health](http://127.0.0.1:8080/health) · [OpenAPI](http://127.0.0.1:8080/openapi.json) |
| FastAPI | `uv run --directory services/ai uvicorn main:app --port 8000` | [Health](http://127.0.0.1:8000/health)                                                          |

For independent starts, export `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for web and API. Pass `DATABASE_URL` only to Axum and demo settings only to web. The root command handles this separation. FastAPI needs no credentials. To use the assistant with independent starts, give web and FastAPI the same `DOXA_ASSISTANT_TOKEN`. Next.js calls Axum on loopback. Axum asks Supabase Auth to validate the bearer token and resolves the role from PostgreSQL on every identity read.

## Verification

- Run `pnpm generate` after API changes. Commit the generated TypeScript contract with the API. Run `pnpm lint` and `pnpm build`.
- In `services/api`, run `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test`. To include the database tests, set `TEST_DATABASE_URL` to a disposable migrated database and run `cargo test -- --include-ignored --test-threads=1`. They leave synthetic accounts and requests behind.
- In `services/ai`, run `uv sync --locked`, `uv run ruff check`, `uv run ruff format --check`, `uv run mypy .` and `uv run python -m pytest`.
- With the seeded demo running, install Chromium using `pnpm exec playwright install chromium` and run `pnpm e2e`. To include the demo-disabled test, build the web app, start a second instance with `node --env-file=.env scripts/dev.mjs --non-demo`, then run `NON_DEMO_URL=http://localhost:3010 pnpm e2e`. CI runs both modes against isolated local services.

[Acceptance scenarios](docs/execution/acceptance.md) include the future CV redaction checks. B01 does not ingest or embed documents. To check a local CV archive before import, see the [CV inventory](docs/execution/cv-inventory.md).
