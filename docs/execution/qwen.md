# ETIC Qwen verification

[A01](https://github.com/tc13-team-4/agentic/issues/5) · 21 December 2026

**Live ETIC run, 21 December 2026.** The supplied credential and model worked. The final diagnostic exited 1 because two checks were inconclusive. Mixed French and Darija missed the expected count and a nested native tool argument arrived as a string. Keep the staffing guide on explicit JSON instructions with local validation. Require manager review of every proposal.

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

**Recording results.** Record the date, sanitized outcome and measured time when repeating these checks. Supported means the named check passed. A different reply, missing model ID, generic HTTP rejection or unexpected timeout is inconclusive. A missing or different initial model ID makes all subsequent results inconclusive. Mark unsupported only after confirming an explicit provider restriction. An unrun check stays untested. Elapsed times include client setup, network and any retry. The interview time covers all turns. Repeat before drawing performance conclusions.

## Capability matrix

Timings below come from the final diagnostic run, with additional controls identified separately. Across five runs, basic chat took 1,474, 5,719, 1,019, 1,903 and 2,438 ms. The sample is too small for a latency guarantee. No feature was conclusively ruled out.

| Capability | Verification method | Observed result | Status | Limitations | Recommended fallback |
|---|---|---|---|---|---|
| Authentication | Send valid bearer, then dummy bearer | Completion accepted, dummy denied in 1,252 ms | Supported | Checks access for this route only | Check access with ETIC and stay local |
| Model availability | Match response model to requested ID | ETIC omitted one route prefix, vendor/model matched exactly | Supported | No independent verification of weights | Confirm ambiguous IDs with ETIC |
| Basic chat and latency | Exact one-word reply | Matched in 2,438 ms | Supported | Includes client setup | Manual or local guide |
| System instruction | System color conflicts with user color | System color won in 1,333 ms | Supported | Single precedence check | Keep all controls server-side |
| Conversation | Recall code after assistant turn | Correct in 1,343 ms | Supported | Short history only | Use confirmed form fields |
| English | Total two groups of jobs | Correct in 1,569 ms | Supported | Comprehension only | Local English questionnaire |
| French | Total two groups in French | Correct in 1,563 ms | Supported | No fluency assessment | Manual entry |
| Algerian Darija | Arabic-script headcount question | Correct in 1,566 ms | Supported | One dialect sample | Manual entry |
| French and Darija | Mixed French and Latin-script Darija totals | Missed 6 on repeated probes, 1,506 ms in final run | Inconclusive | A separate repeat gave 5. Arithmetic and interpretation cannot be isolated | Enter and confirm each site count manually |
| JSON and fallback | Prompt for preview with count 3, validate locally | Correct action and typed count in 1,006 ms | Supported | No native features required | Reject invalid suggestions, stay local |
| Native structured output | Send strict JSON Schema without schema in text | Valid nested object in 1,604 ms | Supported | A match cannot establish universal enforcement | Prompted JSON and validation |
| Native tool call | Force one PreviewCount function | One validated count of 3 in 1,501 ms | Supported | Flat arguments only, no execution | Prompted JSON and validation |
| Nested tool arguments | Require an object inside Preview | Argument encoded as a string, rejected in 1,567 ms | Inconclusive | Also observed with automatic tool choice | Never coerce or dispatch. Use validated JSON |
| Streaming | Require SSE content, expected text and done marker | Complete in 1,231 ms | Supported | No measurement of buffering or first token | Non-streamed chat |
| Timeout | Impose a 10 ms client deadline | Client stopped, 666 ms including client setup | Supported | Gateway deadline unknown | Keep draft, retry later |
| Invalid response | Validate a plaintext completion as a proposal | Rejected in 1,154 ms including generation | Supported | Controlled mismatch, malformed envelopes tested offline | Discard response |
| Failure handling | Dummy credential and separate invalid-model control | Auth denied, unknown model returned HTTP 400 | Supported | No induced outage or quota exhaustion | Check configuration, continue locally |
| Staffing interview | Four synthetic turns through the same FastAPI suggestion function | Final structured checks passed in 4,992 ms | Supported | Earlier attempts had multiple questions, changed language or expanded skill names | Ask about one skill at a time, review each field |
| Reply language after a quick-reply button | English, French and Darija staffing turns, three buttons, 36 requests through the suggestion function | 36 of 36 replies kept the language | Supported | Separate scripted check. Language detected by script and common words. A prompt rule alone kept 16 of 24 | Server marks button clicks as not typed by the manager |
| Context window, quotas, retention | Inspect ordinary response metadata | No request or token limit headers observed | Untested | No load test or retention agreement | Keep turns small and synthetic, confirm terms with ETIC |

## Connected walkthrough

With the [isolated manager demo](../../README.md#optional-connected-guide), choose **Qwen demo**. Start with “We have signed two new contracts in western Algeria. I need someone to manage those clients, but I don't really know what skills they should have or how to evaluate them.” Clarify the role and sites, then ask about language skills and CRM. Review proposals as they arrive. On the grid, ask how to assess French, then English.

A Chromium walkthrough used a simulated manager identity, real web server action, FastAPI and ETIC. The first turn asked for clarification without proposing a field. Accepting reviewed suggestions produced Account Manager in Sales, two vacancies in Oran, one in Tlemcen, renewals, French and English, trainable CRM and two criteria with five scoring descriptions plus N/A each. The grid showed two of two essential skills covered. A separate attempt requesting both criteria together switched to local mode. The provider can return inconsistent replies, including a different language or a summary that conflicts with a field. Verify the actual proposal values before accepting.

## Offline evidence and boundaries

Run `uv run --directory services/ai python -m pytest` without credentials. HTTP doubles exercise valid and malformed replies, wrong actions and arguments, unsupported request shapes, SSE truncation, authentication errors, rate limiting, network loss and timeout. The synthetic interview starts with uncertain staffing needs for two western Algerian contracts. It checks for a focused question, then supplies fixed manager confirmations for Account Manager in Sales, two Oran vacancies and one in Tlemcen, renewals, French and English, trainable CRM experience and two criteria with five distinct levels each. It never applies model output to the next form.

Run `pnpm build` and `pnpm exec playwright test -c tests/connected/playwright.config.ts` with ports 8000, 8080 and 3095 free. Simulated identity and AI services exercise individual acceptance and review in the Account Manager scenario, then role loss and recovery with a manual edit and unsent text. The [local preview](../../README.md#preview-without-credentials) covers the full manual and local questionnaires. These checks passed locally. They establish application behavior only.

The staffing server action limits the serialized request to 24,000 JS string units and the conversation to 12 messages. FastAPI allows 12 proposals. Only the demo manager can select connected guidance. HTTP 502, 503 or 504 permits one retry after 200 ms within the same deadline unless Retry-After is present. No retries after partial output, authentication errors, 429 or invalid suggestions. The staffing guide always uses the validated JSON fallback, even when native features work. The synthetic preview only permits a count from 1 to 5. There is no dispatcher. Future actions require authorization and validation in Axum and explicit confirmation where applicable.

Use synthetic staffing data only. Never send candidate documents. Before any future embedding, remove names, contacts and other personal information and index only anonymized professional evidence. See the [redaction acceptance checks](acceptance.md#3-search-for-evidence-across-languages).
