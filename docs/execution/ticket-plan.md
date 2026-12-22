# Doxa Hire · GitHub tickets

Published under [PRD #1](https://github.com/tc13-team-4/agentic/issues/1) · [Backlog](backlog.md) · [Acceptance checks](acceptance.md)

**49 tickets across three groups.** The group identifies the lead area. Each ticket covers the behavior end to end, including the necessary data, authorization, API, user interface and tests. Use the existing Next.js, Axum, FastAPI and Supabase plan. Keep manual entry and review available when Qwen is offline.

**How to read the plan**

- B, A and F are stable ticket IDs. Open the GitHub number beside an ID to see live status. Source numbers refer to the 46 backlog entries. The tables record direct dependencies at publication.
- P0 covers the six-role demonstration. P1 completes the agreed experience. P2 is optional. Priority is independent of technical dependencies. Version badges and counts are included in P0 because the acceptance checklist checks them. The full visual revision comparison stays P1.
- For each ticket, verify observable behavior through the user journey and use focused API checks for permissions, concurrent actions or retrieval when needed. Keep data scoped, validate transitions in Axum, record decisions and handle empty, loading and failure states.
- **First four tickets** — B01 sign-in, A01 gateway check, A02 CV inventory and F01 staffing preview. These can run in parallel. B01 establishes shared root configuration. The other three can be tested independently with local inputs.

| Group | P0 | P1 | P2 | Total |
|---|---:|---:|---:|---:|
| Backend | 16 | 1 | 0 | 17 |
| AI | 10 | 5 | 0 | 15 |
| Frontend | 11 | 4 | 2 | 17 |

## Backend

[Open Backend tickets on GitHub](https://github.com/tc13-team-4/agentic/issues?q=is%3Aissue%20label%3Aarea%3Abackend)

| ID | Priority | Title | Blocked by | What it delivers |
|---|---|---|---|---|
| [B01](#b01) · [#2](https://github.com/tc13-team-4/agentic/issues/2) | P0 | Sign in to six workspaces | None | Each demo account opens its own workspace and can read its authorized identity. |
| [B02](#b02) · [#8](https://github.com/tc13-team-4/agentic/issues/8) | P0 | Submit a staffing request | B01, F01 | A manager saves an editable request and submits a dated revision to HR. |
| [B03](#b03) · [#11](https://github.com/tc13-team-4/agentic/issues/11) | P0 | Review and clarify a request | B02 | HR can return a field, compare the reply, then approve or deny the need. |
| [B04](#b04) · [#17](https://github.com/tc13-team-4/agentic/issues/17) | P0 | Authorize a versioned launch | F03 | HR approves the exact profile and strategy before the recruiter activates the campaign. |
| [B05](#b05) · [#18](https://github.com/tc13-team-4/agentic/issues/18) | P0 | Import private application files | B04, A02 | A recruiter opens a campaign with its existing applications and correct private documents. |
| [B06](#b06) · [#20](https://github.com/tc13-team-4/agentic/issues/20) | P0 | Record screening decisions | B05 | Recruiters defer, shortlist or reject and forward eligible applications in bulk. |
| [B07](#b07) · [#24](https://github.com/tc13-team-4/agentic/issues/24) | P0 | Invite one assessor per skill | B06 | Coordinators create a separate interview for each required skill and shortlisted candidate. |
| [B08](#b08) · [#28](https://github.com/tc13-team-4/agentic/issues/28) | P0 | Confirm or propose a time | B07, F05 | A candidate can select an offered slot or request an alternative from the application tracker. |
| [B09](#b09) · [#32](https://github.com/tc13-team-4/agentic/issues/32) | P0 | Move, cancel or reassign interviews | B08 | A coordinator changes affected appointments without stale reminders or false absences. |
| [B10](#b10) · [#33](https://github.com/tc13-team-4/agentic/issues/33) | P0 | Submit a human evaluation | B08 | An assessor completes the assigned rubric and loses file access when the assignment ends. |
| [B11](#b11) · [#40](https://github.com/tc13-team-4/agentic/issues/40) | P0 | Submit independent percentage reviews | F08 | Only the hiring manager and HR director submit their own percentage and note per finalist and criterion. |
| [B12](#b12) · [#25](https://github.com/tc13-team-4/agentic/issues/25) | P0 | Close without finalists | B06 | When nobody reaches evaluation, HR and the manager can jointly close unfilled vacancies. |
| [B13](#b13) · [#43](https://github.com/tc13-team-4/agentic/issues/43) | P0 | Record a joint final decision | B12, F09 | HR records the exact hire or no-hire proposal both reviewers approved. |
| [B14](#b14) · [#45](https://github.com/tc13-team-4/agentic/issues/45) | P0 | Request a focused follow-up | B13 | HR can reopen a point for assessment and return the revised evidence for fresh approval. |
| [B15](#b15) · [#6](https://github.com/tc13-team-4/agentic/issues/6) | P0 | Inspect the audit timeline | B01 | An authorized HR user filters recorded events and opens their historical sources. |
| [B16](#b16) · [#34](https://github.com/tc13-team-4/agentic/issues/34) | P1 | Deliver reliable reminders | B09 | Participants receive the current invitation, calendar download and reminders once. |
| [B17](#b17) · [#48](https://github.com/tc13-team-4/agentic/issues/48) | P0 | Rehearse the six-role release | B14, A06, A08, A10, A11, F02, F06, F10 | A resettable demonstration runs from staffing request to recorded outcome with six accounts. |

## AI

[Open AI tickets on GitHub](https://github.com/tc13-team-4/agentic/issues?q=is%3Aissue%20label%3Aarea%3Aai)

| ID | Priority | Title | Blocked by | What it delivers |
|---|---|---|---|---|
| [A01](#a01) · [#5](https://github.com/tc13-team-4/agentic/issues/5) | P0 | Verify Qwen and offline behavior | None | A synthetic request proves what the gateway supports and how a failure appears. |
| [A02](#a02) · [#4](https://github.com/tc13-team-4/agentic/issues/4) | P0 | Inspect the 400 CVs | None | A local import preview reports readable PDFs, page counts and unusable sources. |
| [A03](#a03) · [#26](https://github.com/tc13-team-4/agentic/issues/26) | P0 | Search CVs with citations | F04, A01 | A recruiter asks in English and opens highlighted evidence in a French or English CV. |
| [A04](#a04) · [#12](https://github.com/tc13-team-4/agentic/issues/12) | P0 | Clarify and confirm a chat action | B02, A01 | A user asks for status or previews a change and confirms it once. |
| [A05](#a05) · [#37](https://github.com/tc13-team-4/agentic/issues/37) | P0 | Answer assigned-document questions | A03, B10 | Coordinators consult approved requirements and assessors retrieve evidence for their own assignments. |
| [A06](#a06) · [#39](https://github.com/tc13-team-4/agentic/issues/39) | P0 | Suggest interview questions on request | A05 | An assessor can ask for optional questions for one assigned criterion. |
| [A07](#a07) · [#29](https://github.com/tc13-team-4/agentic/issues/29) | P0 | Propose a per-skill schedule | B07, A04 | The coordinator receives qualified assessor suggestions and can approve or override them. |
| [A08](#a08) · [#35](https://github.com/tc13-team-4/agentic/issues/35) | P0 | Recover from an assessor absence | A07, B09 | The coordinator reviews replacements at the original time before considering new slots. |
| [A09](#a09) · [#16](https://github.com/tc13-team-4/agentic/issues/16) | P1 | Fill requests from manager input | A04 | A manager previews stated facts in the staffing form without invented requirements. |
| [A10](#a10) · [#41](https://github.com/tc13-team-4/agentic/issues/41) | P0 | Prepare the HR comparison | A04, F08 | A recruiter requests an unranked comparison with attributed comments and missing reports. |
| [A11](#a11) · [#10](https://github.com/tc13-team-4/agentic/issues/10) | P0 | Reconstruct Samira’s June recruitment | B15, A01 | An audit reader asks about an old campaign and opens a source for every decision. |
| [A12](#a12) · [#36](https://github.com/tc13-team-4/agentic/issues/36) | P1 | Execute authorized recruitment actions | A04, B09, F06 | Recruiters request opinions or forward shortlisted records. Coordinators manage assignments and appointments through chat. |
| [A13](#a13) · [#30](https://github.com/tc13-team-4/agentic/issues/30) | P1 | Refine searches in plain language | A03 | Recruiters can inspect, edit and clear filters extracted from a question. |
| [A14](#a14) · [#44](https://github.com/tc13-team-4/agentic/issues/44) | P1 | Explain disagreements to HR | F09, A05 | HR sees cited points to verify when a manager and assessor disagree. |
| [A15](#a15) · [#31](https://github.com/tc13-team-4/agentic/issues/31) | P1 | Benchmark retrieval quality | A03 | A repeatable report shows how well search finds and cites relevant evidence. |

## Frontend

[Open Frontend tickets on GitHub](https://github.com/tc13-team-4/agentic/issues?q=is%3Aissue%20label%3Aarea%3Afrontend)

| ID | Priority | Title | Blocked by | What it delivers |
|---|---|---|---|---|
| [F01](#f01) · [#3](https://github.com/tc13-team-4/agentic/issues/3) | P0 | Preview a staffing request | None | A manager can enter a multi-location request and review it before submission. |
| [F02](#f02) · [#13](https://github.com/tc13-team-4/agentic/issues/13) | P0 | Track the manager’s request | B03 | The manager sees the dated stage, next action and responsible person after each handoff. |
| [F03](#f03) · [#14](https://github.com/tc13-team-4/agentic/issues/14) | P0 | Write the posting and rubric manually | B03 | A recruiter drafts the posting and sourcing plan while the manager defines the shared rubric. |
| [F04](#f04) · [#21](https://github.com/tc13-team-4/agentic/issues/21) | P0 | Browse applications and private PDFs | B05 | Recruiters search, sort, filter and page through one campaign and inspect each file. |
| [F05](#f05) · [#22](https://github.com/tc13-team-4/agentic/issues/22) | P0 | Track two candidate applications | B05 | Candidates see independent application cards, documents and next steps on desktop and mobile. |
| [F06](#f06) · [#23](https://github.com/tc13-team-4/agentic/issues/23) | P0 | Ask the manager for a second opinion | B05 | A recruiter shares one application and a question with the manager and receives a contextual reply. |
| [F07](#f07) · [#27](https://github.com/tc13-team-4/agentic/issues/27) | P1 | Review CVs side by side | F04, B06 | Recruiters keep their place while switching between table, split-screen and Kanban views. |
| [F08](#f08) · [#38](https://github.com/tc13-team-4/agentic/issues/38) | P0 | Compare and send the decision packet | B10 | Recruiters compare four candidates at a time and manually send one dated revision to HR and the manager. |
| [F09](#f09) · [#42](https://github.com/tc13-team-4/agentic/issues/42) | P0 | Compare three perspectives per criterion | B11 | HR sees the assessor’s original rating and both percentage reviews beside their notes. |
| [F10](#f10) · [#46](https://github.com/tc13-team-4/agentic/issues/46) | P0 | Trace version badges and outcomes | B13 | Reviewers see the application, screening and rubric versions and counts under the original version. |
| [F11](#f11) · [#19](https://github.com/tc13-team-4/agentic/issues/19) | P1 | Compare profile revisions | B04 | Reviewers can inspect changes side by side before deciding whether a manual review is warranted. |
| [F12](#f12) · [#15](https://github.com/tc13-team-4/agentic/issues/15) | P1 | Act from a live inbox | B03 | Internal users see current work, blockers, reminders and direct links across campaigns. |
| [F13](#f13) · [#47](https://github.com/tc13-team-4/agentic/issues/47) | P1 | Explore HR recruitment analytics | B13 | HR can drill into vacancy counts, stage durations, overdue reviews and funnel totals. |
| [F14](#f14) · [#49](https://github.com/tc13-team-4/agentic/issues/49) | P0 | Deliver the clickable Figma journey | B14, A06, A08, A10, A11, F02, F06, F10 | A reviewer can navigate six role sections and the candidate portal at both screen sizes. |
| [F15](#f15) · [#50](https://github.com/tc13-team-4/agentic/issues/50) | P0 | Rehearse the complete jury demo | B17, F14 | A resettable walkthrough connects the six accounts, live app and clickable prototype. |
| [F16](#f16) · [#7](https://github.com/tc13-team-4/agentic/issues/7) | P2 | Find actions by keyboard | B01 | An internal user can open a command palette and navigate to a permitted action. |
| [F17](#f17) · [#9](https://github.com/tc13-team-4/agentic/issues/9) | P2 | Offer a dark theme | F01 | Users can switch themes and retain their preference. |

## Acceptance criteria by ticket

The checks below summarize the published acceptance criteria. Each GitHub issue contains its full acceptance criteria and native dependency links.

### Backend checks

#### B01

**Sign in to six workspaces** · Backlog 01, 02, 03

- [ ] Start the monorepo against a clean Supabase instance with migrations, a generated Axum client and six demo identities.
- [ ] Verify role navigation, sign-out, a forbidden cross-account request and a clean CI run. Keep the account selector demo-only.
- [ ] Document a clean local start, sample configuration and service health checks. Keep secrets and CVs out of source control. Use Next.js with an Axum API, Supabase Auth and an independently runnable FastAPI service.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B02

**Submit a staffing request** · Backlog 02, 04

- [ ] Persist a draft with duties, skill categories, dates and vacancies by site. Reopen it after sign-in.
- [ ] Reject invalid submissions on the server and show the manager the submitted record. Record the actor and time.
- [ ] Show field validation for missing duties and nonpositive vacancy counts. Reopen a draft with two positions in Oran and one in Tlemcen.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B03

**Review and clarify a request** · Backlog 05, 06

- [ ] Clarification keeps the request active. A manager can respond and resubmit the revised value.
- [ ] Approval creates one recruiter handoff. Denial records a reason and prevents posting preparation.
- [ ] Display actionable requests in HR’s approval center. Retain each clarification, changed value and the reason for the final response.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B04

**Authorize a versioned launch** · Backlog 08, 09

- [ ] Return a draft for edits or approve it. Prevent early launch and record which approved channels were used.
- [ ] Preserve original revisions, reasons, authors and timestamps. Require approval of material revisions and keep the historical rubric accessible.
- [ ] Record approved channels without external posting. An edited profile cannot silently inherit approval of a prior revision.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B05

**Import private application files** · Backlog 11, 12

- [ ] Use an explicit demo mapping from source IDs to openings and profile versions. Import twice without duplicate applications.
- [ ] Show incomplete documents and failures. Verify two applications by one person retain different files and unauthorized direct requests fail.
- [ ] Keep files private and check permissions on each retrieval. Prevent expired assignments from reopening documents through saved links.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B06

**Record screening decisions** · Backlog 15

- [ ] Require reasons for both selection and rejection. Preserve the original and screening profile versions independently.
- [ ] Preview skipped records and reasons. Forward only eligible records to evaluation and verify that other applications retain their states.
- [ ] Allow applications in one opening to progress independently. Bulk forwarding never makes a screening decision for the recruiter.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B07

**Invite one assessor per skill** · Backlog 18

- [ ] Choose one eligible assessor, duration, location or link, preparation details and slots per session. Support manual scheduling without AI.
- [ ] Confirm invitations once. Grant access for the relevant assignment only and show each interview separately.
- [ ] Allow assessors to maintain their expertise and availability. Show unscheduled applicants, pending confirmations and outstanding evaluations in the weekly view. Support individual and group invitations.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B08

**Confirm or propose a time** · Backlog 19

- [ ] Show the current appointment, type, duration, location and preparation details to authorized participants.
- [ ] Race two users for one slot. Only one succeeds. A request for another date stays visible until resolved.
- [ ] Confirm a replacement time after a candidate requests Thursday morning. Show the same active slot to all participants and keep other skill interviews unchanged.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B09

**Move, cancel or reassign interviews** · Backlog 20

- [ ] Preserve candidate confirmation when only the assessor changes. Revoke the previous grant, notify affected people and retain history.
- [ ] A changed time requires reconfirmation. Canceled or superseded appointments cannot produce reminders or no-shows. Test bulk changes and retries.
- [ ] Record the old and new appointment, reason and author. Notify participants after commit and invalidate only the affected assignment grants.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B10

**Submit a human evaluation** · Backlog 21

- [ ] Support interviews, practical tests and role-play. Autosave observations and require a human 1–5 rating or explicit N/A for each assigned criterion.
- [ ] Verify 4, 5 and N/A yield 4.5. All N/A yields no mean. Submission ends access through all file routes while preserving HR history.
- [ ] Show assigned interviews, authorized CVs, approved rubric versions and pending forms. Incomplete observations block submission. End assignment access on reassignment, cancellation and closure too.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B11

**Submit independent percentage reviews** · Backlog 45

- [ ] Preserve private drafts and require a nonblank note plus 0–100% on submission. Zero is valid and missing remains pending.
- [ ] Keep assessor scores unchanged. Restrict access on all routes, isolate applications and preserve attributed revisions.
- [ ] Store author, role, date, application, criterion and evidence revision. Reject whitespace-only notes, out-of-range marks, cross-reviewer edits and unauthorized reads through API or chat.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B12

**Close without finalists** · Backlog 24

- [ ] Use an empty or completed screening summary without requiring fictional interview reports or ratings. Reject closure with unresolved candidates.
- [ ] Require both approvals of one no-hire proposal. HR alone records closure. A changed proposal voids prior approvals.
- [ ] Exercise both an empty campaign and a campaign where every application was rejected. Distinguish a closed vacancy from one still open.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B13

**Record a joint final decision** · Backlog 24

- [ ] Require submitted reviews for every finalist. Marks alone never approve hiring. Reject unilateral or stale decisions.
- [ ] Support partial fills, remaining vacancies and separate application outcomes. Preserve the author and date of every approval.
- [ ] Do not allow a prior signature to approve changed evidence, a different applicant or a new percentage review. Update candidate trackers only for recorded outcomes.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B14

**Request a focused follow-up** · Backlog 25

- [ ] Create a scoped new assignment, preserve the first evaluation and block closure while required evidence is pending.
- [ ] The recruiter forwards the revised packet to both reviewers. Invalidate earlier approvals and retain their history.
- [ ] Show the candidate a follow-up step on the correct application. Prevent closure while required results are pending.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B15

**Inspect the audit timeline** · Backlog 35

- [ ] Record and display actor, date, decision, reason and profile version when applicable. Test with seeded records before all workflows exist.
- [ ] Filter by actor, record, event and period. Deny ordinary edits, cross-campaign reads and access after revocation. Each later workflow must emit its own events.
- [ ] Keep an append-only timeline with references to source events, recorded reasons, revisions and decision authors. Exclude secrets and unnecessary document content.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B16

**Deliver reliable reminders** · Backlog 22

- [ ] Provide in-app and test-inbox delivery with retries. Never contact real candidates during rehearsal.
- [ ] Verify a late retry cannot resurrect a canceled or superseded appointment.
- [ ] Provide a day view, calendar download, in-app alerts and test email. Revalidate appointment status immediately before delivery.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### B17

**Rehearse the six-role release** · Backlog 37, 39

- [ ] Run the core browser journey, authorization checks and concurrency tests against clean seed data. Include historical versions, conflicting scores and a June campaign.
- [ ] Demonstrate Qwen failure and manual recovery locally. Verify hosted staging uses authorized data only. Document how to reset and what is seeded.
- [ ] Run a clean-database CI suite. Test role boundaries, appointment races, stale approvals, prompt injection, document access expiry and continued use of manual workflows.

### AI checks

#### A01

**Verify Qwen and offline behavior** · Backlog 26

- [ ] Probe chat, structured responses, tool calls, streaming and timeout handling using a server-side credential. Record limits and unsupported features.
- [ ] A development-only test displays success or an actionable error. Neither secrets nor real CV text appear in the test output.
- [ ] Use the supplied ETIC Qwen model through an isolated provider adapter. Confirm a schema-validated fallback when native tools are unavailable.

#### A02

**Inspect the 400 CVs** · Backlog 11

- [ ] Produce stable source IDs, checksums and extraction status for all 400 files. Exercise one broken fixture.
- [ ] Repeat the scan consistently. Keep private PDFs, extracted text and embeddings outside Git.
- [ ] Record the source-to-opening mapping separately from the PDFs. Report missing documents and changes to checksums for repeatable imports.

#### A03

**Search CVs with citations** · Backlog 27, 28

- [ ] Redact names, contact details and other personal identifiers before embedding. Index only professional evidence. Keep the original private file and identity mapping separate. Quarantine uncertain extractions and verify the embedding inputs with the [privacy checks](acceptance.md#3-search-for-evidence-across-languages).
- [ ] Use permission-filtered hybrid retrieval with multilingual embeddings and exact keywords. Preserve section, page and highlight location. Reindex changed documents only.
- [ ] Check CV-0047, CV-0162 and CV-0311. Separate training and unrelated projects, show uncertainty and return exact counts through authorized queries.
- [ ] Use local BGE-M3 vectors, Supabase pgvector and keyword retrieval with page coordinates. Restrict sources before model context, send only needed excerpts and keep local search available offline.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A04

**Clarify and confirm a chat action** · Backlog 30

- [ ] Use the manager’s existing draft-save action as the first real write. Ask for missing details together and offer authorized duplicate-name choices.
- [ ] Show before/after values and affected records. Test cancellation, lost permission, stale preview, repeat confirmation and the corresponding audit entry.
- [ ] Use one LangGraph orchestrator. Status answers link to permitted records. Before/after cards show recipients and affected records. Distinguish dismissing a preview from confirming cancellation.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A05

**Answer assigned-document questions** · Backlog 29

- [ ] Index profiles and rubric revisions. Cite approved documents and recheck permission on each query, chat follow-up and citation.
- [ ] After assignment expiry, deny access even through cached chat. A hostile instruction in a CV must not trigger a tool.
- [ ] Never reveal other applications or private final-review notes in assessor replies. Distinguish an approved profile revision from its historical versions.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A06

**Suggest interview questions on request** · Backlog 29

- [ ] Clarify an ambiguous criterion. Show no unsolicited questions after schedule confirmation.
- [ ] An unauthorized criterion is refused. Suggestions never modify the rubric, evidence or human ratings.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A07

**Propose a per-skill schedule** · Backlog 31

- [ ] Ask for duration and date range together. Use backend availability and workload, including provisional bookings, to suggest and explain each match.
- [ ] Two candidates and two skills produce four valid sessions. Create no assignment or invitation before explicit confirmation.
- [ ] Use backend scheduling calculations, including simultaneous conflicts within the same proposed group. Preserve existing sessions when replanning.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A08

**Recover from an assessor absence** · Backlog 31

- [ ] Search the whole window only when needed. Explain blocked sessions. Preview a feasible subset separately before confirmation.
- [ ] Test same-time replacement, last available slot, no options and a stale preview. Notify only after successful revalidation.
- [ ] An assessor-only change keeps the candidate’s confirmation. A time change requires reconfirmation. Confirm any feasible subset separately if the full request is blocked.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A09

**Fill requests from manager input** · Backlog 32

- [ ] Leave unknown details empty, clarify ambiguous dates or skill categories and preserve manual edits.
- [ ] Confirm draft saving separately from submission. No AI drafting of the job posting or sourcing strategy.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A10

**Prepare the HR comparison** · Backlog 43

- [ ] Open a criterion-by-candidate preview in the recruiter workspace. Identify pending, unassigned, N/A and incompatible evidence separately.
- [ ] Show the assessor to contact. Never infer a score or send a report or reminder through chat. The recruiter sends the packet manually.
- [ ] Show up to four candidates at once with navigation across the opening. Compare only compatible criteria. Never expose final reviewers’ private percentage notes to the recruiter.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A11

**Reconstruct Samira’s June recruitment** · Backlog 44

- [ ] Resolve ambiguous campaigns in English or French. Retrieve all authorized events in order with actor, date and original profile version. Distinguish campaign history from month-only results.
- [ ] Test multiple pages, missing versions, superseded decisions and revoked access. Tracker access alone reveals no audit facts.
- [ ] For every decision show the author, date, job profile version and authorized source. Distinguish a June-only query from the campaign active in June. Check permissions before discovery, in model context and when following historical links.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A12

**Execute authorized recruitment actions** · Backlog 30, 42

- [ ] Reuse the existing manual actions. Confirm all writes with exact targets. Keep assessor chat read-only and sourcing manual.
- [ ] Recheck every affected record and report actual results. A cancellation, denied action or replay must never send duplicate messages.
- [ ] Provide authorized reads for pending approvals, comparisons and version filters. Allow explicit reassignment, move or cancellation only to coordinators. A shortlist handoff cannot send a final decision packet.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A13

**Refine searches in plain language** · Backlog 41

- [ ] Use campaign-scoped filters and show evidence from the same project when combined usage is requested.
- [ ] Distinguish professional Python work in banking from training and unrelated projects. Filters do not change decisions.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A14

**Explain disagreements to HR** · Backlog 33

- [ ] Highlight conflicting evidence even when both percentages agree. Distinguish different skills and incompatible versions.
- [ ] No invented facts, AI marks, ranking or recommendation. Verify that only authorized final reviewers can see their private notes.
- [ ] Even if the manager and HR both give the same percentage, check for a conflicting assessor observation. Cite each source and leave all scores unchanged.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### A15

**Benchmark retrieval quality** · Backlog 34

- [ ] Evaluate 20–30 labeled cases covering both languages, no evidence and cross-project false positives.
- [ ] Report measured precision, recall on reviewed examples, latency, citation errors and unsupported claims. State coverage limits.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

### Frontend checks

#### F01

**Preview a staffing request** · Backlog 04

- [ ] Build a responsive, locally runnable Next.js flow with reusable form controls and a review screen. No live credentials required.
- [ ] Show two Oran vacancies and one Tlemcen vacancy. Validate conditional fields and positive counts. Keep unsent input editable. Persistence follows in the submission ticket.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F02

**Track the manager’s request** · Backlog 06

- [ ] Distinguish clarification, denial and approval visually. Link each pending action to its record.
- [ ] Refresh in a separate session and verify persisted history and vacancy counts. Handle narrow screens and unavailable records.
- [ ] Show vacancies by site, current owner, progress and next action. An active clarification must never look like a rejection.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F03

The [guided staffing decision](../adr/0001-guided-staffing-preview.md) permits preliminary evaluation suggestions in the request. The manager retains final control after approval.

**Write the posting and rubric manually** · Backlog 07

- [ ] Show approved duties, qualifications, location, terms and documents. Store the recruiter’s chosen channels and reasons.
- [ ] Check the exact persisted package and manager-defined scoring anchors. Complete it with Qwen offline. Disallow AI rewriting or channel recommendations.
- [ ] Display required documents, work terms and qualifications. Keep the manager’s rubric and recruiter-authored strategy editable until submitted for HR review.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F04

**Browse applications and private PDFs** · Backlog 13

- [ ] Show stage and version filters, PDF navigation, incomplete documents and missing or forbidden files.
- [ ] Verify application isolation, empty states and links after refresh. Unauthorized file links return no content.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F05

**Track two candidate applications** · Backlog 16

- [ ] Use a horizontal desktop timeline and a vertical mobile timeline. Show only candidate-facing information.
- [ ] Use separate documents, statuses and outcomes. Deny other accounts’ records and hide private reviews. Later actions must update these timelines.
- [ ] Test different submitted materials for one person across two openings. On a phone, stack dated steps vertically. On desktop use a horizontal progress tracker.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F06

**Ask the manager for a second opinion** · Backlog 14

- [ ] Expose only the selected application and permitted evidence. Preserve the inquiry and response in history.
- [ ] Test direct links to unrelated applicants and show the answer to the requesting recruiter.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F07

**Review CVs side by side** · Backlog 17

- [ ] Provide keyboard movement, a review list and linked PDF evidence beside review controls.
- [ ] Require the same screening reasons and authorization across views. Preserve filters and show independent applicant stages.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F08

**Compare and send the decision packet** · Backlog 23

- [ ] Show human ratings, comments, exercise results, version differences and explicitly missing data. Navigate the full set.
- [ ] Verify both recipients see the same revision and that only the authorized recruiter can send it through the interface.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F09

**Compare three perspectives per criterion** · Backlog 46

- [ ] Show 4/5 alongside 65% and 85%, with a 20 percentage point gap only between the percentages. Link source evidence and record points to verify.
- [ ] Handle pending, N/A and incompatible revisions. Do not merge ratings or rank candidates. Keep information internal to the authorized final reviewers.
- [ ] Use each percentage as a separate human input. Submitted reviews and approval decisions are distinct. Use role checks to protect notes on the underlying records.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F10

**Trace version badges and outcomes** · Backlog 09, 10

- [ ] Open the historical criteria from each badge. Verify an applicant screened under V2 remains in the V1 cohort.
- [ ] Check application, shortlist and acceptance totals against recorded outcomes. A revision never changes a decision.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F11

**Compare profile revisions** · Backlog 10

- [ ] Show changed fields, author, date and recorded reason across approved versions.
- [ ] Opening a prior version never triggers reassessment. A user outside the campaign cannot read it.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F12

**Act from a live inbox** · Backlog 36

- [ ] Start with clarification and approval handoffs. Deliver scoped updates with polling fallback and a configurable delay reminder.
- [ ] Verify a completed action disappears after refresh and no other user’s private task appears. Other workflows register tasks when available.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F13

**Explore HR recruitment analytics** · Backlog 36

- [ ] Calculate metrics from authorized records. Keep distinct counts for vacancies and applications.
- [ ] Verify partial hiring and zero-volume campaigns against seeded histories. Deny non-HR access.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F14

**Deliver the clickable Figma journey** · Backlog 38

- [ ] Recreate coded components with instances and variants. Connect AI disambiguation, confirmation, scheduling conflicts, incomplete reports, criterion comparison and cited history.
- [ ] Exercise the clickable journey and reconcile differences with the app. Include empty results, missing files, changed decisions and error recovery.
- [ ] Organize six role sections, desktop and mobile candidate frames, linked AI interactions, empty states, access failures and revised decisions. Verify the flow in Figma presentation mode.

#### F15

**Rehearse the complete jury demo** · Backlog 39

- [ ] Show multilingual CV evidence, one confirmed recovery, assessment access expiry, unranked comparison, percentage review, joint decision and cited historical reconstruction.
- [ ] Identify seeded transitions, verify the manual fallback and record a repeatable rehearsal checklist.
- [ ] Show one Data Analyst campaign with several hundred linked applications. Demonstrate that two keywords in separate projects do not establish use together.

#### F16

**Find actions by keyboard** · Backlog 40

- [ ] Filter shortcuts by role, record scope and workflow state and support keyboard-only use.
- [ ] Recheck permissions after navigation. Protect restricted page titles and do not bypass confirmations.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.

#### F17

**Offer a dark theme** · Backlog 40

- [ ] Use shared tokens for text, backgrounds, badges, form errors and focus indicators.
- [ ] Verify contrast and keyboard visibility on desktop and mobile. Keep PDF content readable.
- [ ] Verify the workflow through the interface or an integration test, including a failure or denied action. Keep role restrictions, recorded decisions and affected views consistent.
