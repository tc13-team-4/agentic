# ETIC Qwen verification

[A01](https://github.com/tc13-team-4/agentic/issues/5) · 21 December 2026

**Live status: untested.** No ETIC URL, model ID or credential was configured during implementation. The opt-in command stopped before sending a request. No provider latency, quota, context window, retention policy or unsupported feature has been established.

## Reproduce

From the repository root, run `uv sync --locked --directory services/ai`. Set the following in your local ignored `.env` with file permissions restricted to your account. Use only the supplied development gateway. Never put values in `.env.example`, browser variables, commands, screenshots or tickets.

- `QWEN_CHAT_URL` is the full HTTPS chat completions URL without URL credentials, query or fragment.
- `QWEN_MODEL` is the ETIC model identifier.
- `QWEN_API_KEY` is the server-side bearer credential.
- `QWEN_TIMEOUT_SECONDS` defaults to 20. Choose a positive value up to 20 to fit the web action's 22-second deadline.

Run the synthetic diagnostic explicitly. It needs no Supabase account or running app.

```sh
uv run --directory services/ai --env-file "$PWD/.env" python probe.py --live
```

The command uses fixed inputs only, including one deliberately invalid synthetic credential after the initial successful request. It checks the configured model before the optional features. It prints check names, outcomes, elapsed milliseconds and fixed advice. Do not enable HTTP debug logging. It exits 0 if all checks match, 1 if any are inconclusive and 2 for missing configuration or opt-in. A failed first request or rate limit stops the run. Subsequent checks are untested. CI runs only offline tests.

**Recording results.** Replace each pending observation below with the date, sanitized outcome and measured time. Supported means the named check passed. A different reply, missing model ID, generic HTTP rejection or unexpected timeout is inconclusive. A missing or different initial model ID makes all subsequent results inconclusive. Mark unsupported only after confirming an explicit provider restriction. An unrun check stays untested. Elapsed times include client setup, network and any retry. The interview time covers all turns. Repeat before drawing performance conclusions.

## Capability matrix

| Capability | Verification method | Observed result | Status | Limitations | Recommended fallback |
|---|---|---|---|---|---|
| Authentication | Send valid bearer, then dummy bearer expecting 401 or 403 | No credential | Untested | Success alone cannot prove enforcement | Check access with ETIC and stay local |
| Model availability | Match returned model ID exactly | No ID | Untested | Aliases may differ | Confirm ID with ETIC |
| Basic chat and latency | Exact one-word reply, wall clock in ms | No sample | Untested | Single cold request | Manual or local guide |
| System instruction | System color conflicts with user color | No sample | Untested | One precedence check | Keep all controls server-side |
| Conversation | Recall code after assistant turn | No sample | Untested | Short history only | Use confirmed form fields |
| English | Total two groups of jobs | No sample | Untested | Comprehension only | Local English questionnaire |
| French | Total two groups in French | No sample | Untested | No fluency assessment | Manual entry |
| Algerian Darija | Arabic-script headcount question | No sample | Untested | One dialect sample | Manual entry |
| French and Darija | Mixed French and Latin-script Darija totals | No sample | Untested | One code-switching sample | Manual entry |
| JSON and fallback | Prompt for preview with count 3, validate locally | No live sample | Untested | No response format or tools required | Reject invalid suggestions, stay local |
| Native structured output | Send strict JSON Schema without schema in text | No sample | Untested | A match cannot establish universal enforcement | Prompted JSON and validation |
| Native tool call | Force one Preview function with typed arguments | No sample | Untested | Forced selection only, no execution | Prompted JSON and validation |
| Streaming | Require SSE content deltas, expected text and done marker | No sample | Untested | Does not measure buffering | Non-streamed chat |
| Timeout | Impose a 10 ms client deadline | No sample | Untested | Does not establish gateway deadline | Keep draft, retry later |
| Invalid response | Pass a plaintext completion through proposal validation | No live sample | Untested | Controlled mismatch | Discard response |
| Failure handling | Invalid credential control, observe refusals and rate limits | No sample | Untested | No induced outage or quota exhaustion | Local guide and manual entry |
| Staffing interview | Four synthetic turns through the same FastAPI suggestion function | No live sample | Untested | Checks structure and key facts, requires human quality review | Use the local workflow |
| Provider limits | Record rejection status and latency during normal probes | No sample | Untested | No load testing, no inferred token limits | Keep turns small, ask ETIC for limits |

## Offline evidence and boundaries

Run `uv run --directory services/ai python -m pytest` without credentials. HTTP doubles exercise valid and malformed replies, wrong actions and arguments, unsupported request shapes, SSE truncation, authentication errors, rate limiting, network loss and timeout. The synthetic interview starts with uncertain staffing needs for two western Algerian contracts. It checks for a focused question, then supplies fixed manager confirmations for Account Manager in Sales, two Oran vacancies and one in Tlemcen, renewals, French and English, trainable CRM experience and two criteria with five distinct levels each. It never applies model output to the next form.

Run `pnpm build` and `pnpm exec playwright test -c tests/connected/playwright.config.ts` with ports 8000, 8080 and 3095 free. Simulated identity and AI services exercise individual acceptance and review in the Account Manager scenario, then role loss and recovery with a manual edit and unsent text. The [local preview](../../README.md#preview-without-credentials) covers the full manual and local questionnaires. These checks passed locally. They establish application behavior only.

The staffing server action limits the serialized request to 24,000 JS string units and the conversation to 12 messages. FastAPI allows 12 proposals. Only the demo manager can select connected guidance. HTTP 502, 503 or 504 permits one retry after 200 ms within the same deadline unless Retry-After is present. No retries after partial output, authentication errors, 429 or invalid suggestions. The staffing guide always uses the validated JSON fallback, even when native features work. The synthetic preview only permits a count from 1 to 5. There is no dispatcher. Future actions require authorization and validation in Axum and explicit confirmation where applicable.

Use synthetic staffing data only. Never send candidate documents. Before any future embedding, remove names, contacts and other personal information and index only anonymized professional evidence. See the [redaction acceptance checks](acceptance.md#3-search-for-evidence-across-languages).
