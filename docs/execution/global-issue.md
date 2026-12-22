# #1 — Doxa Hire — Implement the nine-stage recruitment workflow with six role workspaces and evidence-based AI assistance

Source: https://github.com/tc13-team-4/agentic/issues/1

## Problem Statement

A manager who receives a request for clarification can mistake it for a rejection. A recruiter reviewing hundreds of CVs can find two keywords without knowing whether the applicant used those skills together. Assessors may work from different criteria and retain access long after an interview. A candidate who reschedules can still receive a reminder for the original appointment. When HR needs to explain a decision months later, the evidence is scattered across people, spreadsheets and shared folders.

Doxa needs a reliable answer to three questions throughout recruitment. What happens next? Who can act or see the evidence? Which requirements and decisions led to this outcome?

## Solution

Build **Doxa Hire**, an English, responsive recruitment workspace with six role-specific experiences. Follow a staffing request through HR review, profile definition, sourcing approval, existing application records, screening, evaluation, comparison and final recording. A single campaign can have multiple vacancies, and applications can progress independently.

Give managers a campaign tracker and candidates a separate tracker for each application. Give staff a shared history, clear next actions and an assistant that can fill staffing forms from manager input, filter CVs, retrieve evidence and perform authorized actions. The coordinator confirms proposed assessors and times for each skill. People conduct interviews, score, shortlist and decide. HR records a hire or a no-hire only after HR and the manager agree on the same proposal.

## User Stories

### Shared workspace

1. As a user, I want to sign in to my authorized workspace, so that I can find my tasks without seeing unrelated records.
2. As an internal user, I want an inbox of urgent, pending and blocked actions with links to the relevant records, so that I know what to do next across campaigns.
3. As an internal user, I want my dashboard to refresh when a stakeholder acts, so that I can follow a handoff without contacting them.
4. As an internal user, I want contextual chat and one-click assistance alongside my current record, so that I can keep working while checking evidence.
5. As a user, I want drafts, field-level validation, empty states and recoverable errors, so that missing data or a failed request does not erase my work.
6. As an internal user, I want essential workflows to remain available when the model is offline, so that recruitment can continue.

### Department head and HR review

7. As a manager, I want to save and submit a staffing need with justification, duties, skills, dates and vacancies by location, so that HR can assess the business need.
8. As a manager, I want to switch between a form and a guided conversation that fills only fields supported by my words, so that I can review and correct them before saving.
9. As a manager, I want to distinguish essential, preferred and trainable skills, so that my requirements reflect what someone must do on arrival.
10. As a manager, I want the assistant to ask which stated requirements are essential and which can be learned, so that I can explain the requirements I retain.
11. As an HR director, I want an approval center for staffing needs, launch packages and final proposals, so that I can prioritize outstanding decisions.
12. As an HR director, I want to ask questions beside individual fields and compare revisions, so that I can resolve uncertainty before approving a request.
13. As a manager, I want to reply, revise and resubmit an active request, so that clarification is distinct from denial.
14. As an HR director, I want to approve or deny a need with a recorded rationale, so that only approved needs reach posting preparation.
15. As a manager, I want a dated tracker with the current stage, responsible role, blockers and filled positions by location, so that I can follow progress without calling HR.

### Profile, strategy and versions

16. As a recruiter, I want to write the job description myself using the approved request as my reference, so that the posting reflects the duties, location, qualifications, terms and requested documents.
17. As a recruiter, I want to choose sourcing channels myself and record my rationale, so that HR can assess the sourcing strategy.
18. As a manager, I want to define a shared rubric with scoring guidance, so that assessors evaluate the same competencies consistently.
19. As an HR director, I want to approve or return the exact profile and sourcing strategy, so that launch reflects what I reviewed.
20. As a recruiter, I want to record the approved channels used and activate the campaign, so that the launch has a traceable date.
21. As a reviewer, I want to compare profile and rubric revisions with authors, dates and reasons, so that I can reconstruct what changed.
22. As a reviewer, I want separate badges for the versions used at application, screening and evaluation, so that a later edit cannot obscure earlier decisions.
23. As a reviewer, I want application, shortlist and acceptance counts grouped by original version, so that I can decide whether any individual record merits another look.

### Applications and evidence

24. As a recruiter, I want existing applications filed by campaign with their own CVs and supporting documents, so that I can identify incomplete files.
25. As a recruiter, I want search, sorting, pagination and filters for stage and version, so that I can navigate several hundred applications.
26. As a recruiter, I want table and Kanban views of the same records, so that I can alternate between detailed review and campaign progress.
27. As a recruiter, I want the list, PDF and review controls side by side, so that I can review one application after another without losing my place.
29. As a recruiter, I want to distinguish work experience, training, declared skills and separate projects, so that I can evaluate what a CV actually supports.
30. As a recruiter, I want each claim linked to a highlighted source passage and page, so that I can verify it before deciding.
31. As a recruiter, I want to see missing evidence and retrieval limits, so that I can tell an unverified claim from an established fact.
32. As a recruiter, I want to send one application and a specific question to the manager, so that I can resolve a doubt without sharing the whole applicant pool.
33. As a manager, I want to reply in context, so that my opinion stays attached to the correct application.
34. As a recruiter, I want to defer, shortlist or reject a record and document my selection or rejection reason, so that the screening decision remains accountable.
35. As a recruiter, I want to forward shortlisted applications together and see skipped records with reasons, so that I can reduce repetitive work without losing individual decisions.

### Candidate portal

36. As a candidate, I want one desktop and mobile portal with a separate card for each application, so that I can track two positions independently.
37. As a candidate, I want to view the CV and documents used for each opening, so that I can verify which materials are being considered.
38. As a candidate, I want a dated progress tracker, plain-language status and next action, so that I know if I need to respond.
39. As a candidate, I want to see interview type, duration, location or meeting link, preparation guidance and required materials, so that I can arrive prepared.
40. As a candidate, I want to choose an offered slot or propose another time, so that I can accommodate a conflict.
41. As a candidate, I want a calendar invitation and reminders for the current appointment only, so that I cannot be marked absent for a superseded appointment.
42. As a candidate, I want a clear update when an extra evaluation is needed or an outcome is recorded, so that I know where each application stands.

### Coordination and assessment

43. As an assessor, I want to maintain expertise and availability, so that the coordinator can plan around my commitments.
44. As a coordinator, I want a proposed interview per candidate and required skill with an explanation of the suggested assessor’s expertise, availability and workload, so that I can verify or change each assignment before confirming.
45. As a coordinator, I want daily and weekly views with confirmed and pending slots, so that I can avoid overlaps.
46. As a coordinator, I want to prepare individual and bulk invitations with one chosen assessor per interview, so that I can review the plan before sending it.
47. As a coordinator, I want to see qualified substitutes for the original time before moving an appointment, so that I can minimize disruption to candidates.
48. As a coordinator, I want the assistant to try alternative times when conflicts occur and report unresolved cases, so that I can act on exceptions.
49. As a coordinator, I want to edit, cancel or confirm an exact proposal, so that no candidate receives an unapproved change.
50. As a coordinator, I want a history of past appointments and a single current confirmation per interview, so that attendance and reminders remain accurate.
51. As an assessor, I want a focused list of assigned interviews and pending forms, so that I can prepare and finish my work.
52. As an assessor, I want answers grounded in the assigned CV, role description and rubric, so that I can verify evidence before conducting the interview myself.
53. As an assessor, I want to save observations, test results and my own competency ratings, so that my assessment is reproducible.
54. As an assessor, I want to see missing fields, N/A items and the mean of my ratings, so that I can check the report before submitting.
55. As an HR director, I want access to end when an assignment ends, so that assessors cannot revisit unrelated or expired candidate files.

### Comparison, decisions and audit

56. As a recruiter, I want to compare up to four applicants by criterion, evidence, scores and rubric version, so that I can identify gaps and incomparable ratings.
57. As a recruiter, I want to review and send the dated decision packet from my workspace, so that HR and the manager receive the same revision only when I choose to send it.
58. As an HR director, I want to see conflicting observations grouped by competency and linked to their sources, so that I can distinguish disagreement from different assessment topics.
59. As an HR director, I want to request an additional assessment and receive the revised packet through the recruiter, so that I can resolve open questions while preserving earlier reports.
60. As a manager, I want to approve or disagree with a specific selection or no-hire proposal, so that my approval cannot be applied to a different decision.
61. As an HR director, I want to record only a jointly approved outcome, so that one person's approval cannot close recruitment.
62. As a manager, I want filled positions to remain recorded while others stay open, so that I can track partial fulfillment across locations.
63. As an HR director, I want a searchable timeline of decisions, access events, changes and AI confirmations, so that I can reconstruct a campaign months later.
64. As an HR director, I want to see vacancies, time in stage, the recruitment funnel and overdue work, so that I can identify where recruitment is stalled.

### Assistant controls

65. As a manager, I want the assistant to ask about ambiguous details and leave unstated fields blank, so that saving a draft preserves my own decisions.
66. As a recruiter, I want editable filters derived from my question and linked CV passages, so that I can distinguish professional use on a banking project from separate experience or training.
67. As an internal user, I want to request my authorized approvals, comparisons and version filters in chat, so that I can retrieve the same information as in my workspace.
68. As a recruiter, I want to review and confirm a manager inquiry or forwarding of shortlisted applications in chat, so that I can reduce repetitive work while controlling the exact records affected.

### Chat and orchestration

69. As an internal user, I want one message listing all missing details and clickable choices for ambiguous names, so that I can complete my request without guessing which record will change.
70. As an internal user, I want a read-only status answer with a link to the relevant tracking page, so that I can check the underlying record.
71. As a coordinator, I want to review the current and proposed interview details before confirming, so that I can see who will be affected and notified.
72. As a coordinator, I want the system to check the full period and explain conflicts, so that I can resolve a blocked schedule without losing existing appointments.
73. As a recruiter, I want a campaign summary organized by criterion and candidate, so that I can compare human scores and source comments without a ranking.
74. As a recruiter, I want to see which assessments are missing and whom to follow up with, so that I can review incomplete evidence without treating it as a low score.
75. As an assessor, I want to request optional interview questions for an assigned criterion, so that I can choose, adapt or ignore them while using the same rubric.
76. As a candidate, I want to see each skill interview separately, so that a change to one appointment does not invalidate my other confirmations.

### Historical decisions and final review

77. As an HR director with access to the campaign audit log, I want to ask about a prior recruitment by title and period, so that I can reconstruct its decisions without calling the people involved.
78. As an authorized audit reader, I want every decision linked to its author, timestamp and original profile version, so that I can verify what applied at the time.
79. As a hiring manager, I want to enter a separate percentage and note for each criterion of each candidate under final review, so that HR can see the reasons for my assessment.
80. As an HR director, I want to add my own percentage and note for each criterion alongside the manager’s assessment and the assessor’s original rating, so that the three perspectives stay distinct.
81. As an HR director, I want to compare comments on the same criterion, inspect the underlying evidence and record points to verify, so that I can resolve differences before approving a proposal.

## Implementation Decisions

### Application boundaries

- Use one monorepo with a responsive Next.js App Router and TypeScript web app, a modular Rust/Axum business API, and an internal Python/FastAPI AI service. Publish OpenAPI contracts and generate the typed web client from the business API. Use pnpm workspaces and Turborepo for web packages, Cargo for Rust and uv for Python.
- Use one Supabase project per environment for Auth, private Storage and PostgreSQL including pgvector. Use SQLx for business persistence and Supabase migrations as the single schema history. Keep secrets, original CVs and derived private data outside version control.
- Axum owns permissions, state transitions, scheduling, writes, transactions, audit history and notifications. Every operation checks verified identity, role, resource scope, assignment and current workflow state. The AI service calls the same authorized business operations as the UI. Do not let a client or model supply its own access scope.
- Use scoped live updates through server-sent events with polling fallback. Refresh relevant records after changes. Run indexing, reminders and delivery as retryable background work. Recheck appointment validity before delivery and suppress duplicate sends.

### Records and workflow invariants

- Link account, role, department, staffing request, vacancy, approved profile and rubric revisions, sourcing plan and campaign. A campaign contains independent applications. Each application links a candidate to its own documents, screening history, interviews, evaluations and decisions.
- Separate need approval from launch approval. The recruiter manually writes the job description, chooses sourcing channels and justifies the strategy. Neither the form nor chat uses the LLM for these tasks. HR reviews both before launch. Clarification keeps a request active. Denial ends that request. A recruiter records implementation of the approved sourcing strategy before activating the campaign. Allow internal, job board, professional network and agency channels as recorded choices.
- Preserve revision history, authorship, reasons and approved snapshots. Significant changes require HR approval. Store original application version independently of screening and evaluation versions. Count each application once in its original cohort. A revision alone never changes a human decision.
- Keep campaign progress independent of application progress. Expose only authorized status summaries to candidates. A manager sees counts and expressly shared or authorized review records. An assessor sees only currently assigned documents. A coordinator gets scheduling data and relevant requirements. HR can reconstruct authorized history after operational access ends.
- Keep an interview separate from its appointments. Enforce conflict checks atomically for each assessor and candidate. A request to change time stays visible until resolved. Superseding an appointment cancels its reminders and prevents a no-show against it. Preserve the old appointment and require confirmation of a new time.
- The manager alone defines the rubric without AI suggestions. Apply the same criteria to all candidates under the same approved profile version. Assessors choose their own questions. Require a human response for each assigned criterion before submission, using a 1–5 score or explicit N/A where applicable. Preserve observations and exercise results. Average only rated items. Show no average when none are scored. Distinguish missing responses from N/A and flag incompatible criteria across versions. End assignment-based access on submission, cancellation, reassignment or closure. A follow-up requires a new assignment.
- Bind approvals to the exact decision proposal, affected vacancies and evidence packet revision. Changes invalidate earlier approvals. Block closure during disagreement or pending evaluation. HR alone records the jointly approved outcome. Preserve filled vacancies and require an explicit joint no-hire decision to close unfilled ones.
- Keep append-only audit events with actor, time, action, resource, applicable version, rationale, AI involvement and confirming user. Record document access and revocation without logging CV text or secrets. Reauthorize each confidential file request where immediate revocation is required. Previously downloaded copies cannot be recalled.

### Evidence and assistant

- Ingest the supplied 400 PDFs using a repeatable source manifest, checksums and an explicit demonstration mapping to campaign and profile version. The supplied archive does not specify those mappings. Re-import without duplicates and surface incomplete documents and extraction failures.
- Extract text, section, page and highlight coordinates with PyMuPDF. Generate local multilingual BGE-M3 embeddings. Combine pgvector similarity and keyword search over the authorized document set. Reindex changed documents. Use exact authorized database queries for counts and expose the limits of passage retrieval.
- Enforce document permissions before retrieval and on follow-ups, citation opens and cached results. Minimize text sent to the external gateway. Treat document content as untrusted evidence. Restrict tools by role and validate arguments independently of the model.
- Use one LangGraph orchestrator and an adapter for the supplied ETIC Qwen chat gateway. Verify structured output, native tools, streaming, limits and errors with synthetic prompts. Use schema-validated action proposals if native tools are unavailable. Preserve manual operations and local search when the gateway is unavailable.
- **A. Staffing form.** Extract only facts stated by the manager. Leave unknowns unset, clarify ambiguities, preserve manual edits and show a preview. Saving the confirmed draft and submitting it to HR are separate actions.
- **B. Natural-language filtering.** Show the interpreted criteria as editable filters scoped to the authorized campaign. Apply structured filters and multilingual retrieval. Cite relevant passages, separate partial evidence from verified matches and let users clear the filters without affecting decisions.

### D. Permissions for chat actions

| Role | Available through chat | Boundary |
|---|---|---|
| Recruiter | Ask a manager about a specified application and forward already shortlisted records to evaluation. Prepare a campaign comparison. | Write the posting, select and submit sourcing channels, and send the decision packet in the interface. |
| Evaluation coordinator | Assign or change an assessor, move or cancel one interview, organize a campaign schedule or reschedule an absent assessor’s interviews. | Review and confirm proposed assignments, overrides and replacements. Revoke the previous assignment’s access when a change takes effect. |
| Operational assessor | Consult assigned records, approved criteria and source evidence. Request optional questions for an assigned criterion. | Read-only chat. Only the assessor conducts the interview and submits ratings in the evaluation form. |
| Manager | Fill a staffing request from stated facts and confirm draft saving. | The manager authors the rubric and submits the request through the interface. |
| HR | Check status, evidence, approval queues and disagreements. Reconstruct past decisions only with campaign audit access. | Approvals and final recording stay in the interface. |

The assistant only uses actions already available in the interface. A recruiter can flag a disruption, but only the coordinator authorizes schedule changes. Forwarding a shortlist to evaluation and transmitting a final packet to HR are separate permissions.

### Chat interaction rules

- Resolve records within the signed-in user’s permissions. Ask for all currently missing inputs together. For duplicate names, show selectable options with the opening and relevant date. Wait for an explicit selection. Never expose unauthorized matches.
- For status questions, return the current value and a link to its authorized tracking page. A read, search or preview makes no business change.
- For changes, show a before-and-after card with affected records, old and proposed values, exceptions and notification recipients. Distinguish dismissing the card from confirming an interview cancellation. Require explicit confirmation, then recheck authorization, versions and availability in Axum. If authorization is lost, deny the action. If the proposal is stale, refresh it and ask again.
- Use the same validation and audit rules as the interface. Only report success after a successful backend response. Replays must not repeat a change or notification. A confirmed move supersedes the original slot and requires the candidate to confirm the new time. A confirmed cancellation retires the slot. Suppress obsolete reminders and notify affected participants only after the change succeeds.

### Orchestration 1 · Organize interviews

1. **Set the scope.** Resolve the opening and its shortlist or the absent assessor’s affected appointments. Ask for the date range and interview duration in one message if missing. Read the manager’s approved rubric and the existing bookings.
2. **Plan by skill.** For each shortlisted application, plan one interview per required skill with one assessor. Link each interview to its skill, rubric version and assigned criteria. Reuse existing sessions when replanning. Keep additional evaluations distinct. Show separate appointments and confirmation states to the candidate.
3. **Explain each suggestion.** Axum checks qualification for the skill, availability, candidate and assessor conflicts and workload across the requested window. Suggest the least-loaded qualified, available assessor and show why, including workload in the period. Account for pending sessions in the same proposal. Allow the coordinator to select another eligible assessor.
4. **Recover from absence.** First look for another qualified assessor at the original time. Only if none is available, search all eligible times in the window for a qualified, available assessor. If blocked, show why and which sessions are feasible. Change nothing. A feasible subset needs a separate preview and explicit approval.
5. **Confirm and notify.** Show current and proposed assessor, skill, date, time and recipients. The coordinator must confirm before any assignment, replacement, booking or notification. Recheck the plan before applying it. If stale, request fresh approval. Preserve the candidate’s confirmation for an assessor-only change. If the time changes, retire the old appointment and require reconfirmation. Update only affected access grants and notify affected participants once.

### Interview questions and rubric

- The assessor may request suggestions for a specific assigned criterion after scheduling. Generate optional questions only on an explicit request. If the criterion is unclear, ask the assessor to choose one. Do not generate questions automatically when a schedule is approved.
- Ground suggestions in the approved criterion and role requirements. The assessor may use, edit or ignore them. Suggestions are never candidate facts, evidence, rubric criteria or ratings. Chat cannot write evaluation results. A candidate’s evaluation remains incomplete while any required criterion lacks a human response.

### Orchestration 2 · Prepare the HR summary

1. The recruiter requests a campaign summary. Resolve the authorized opening and gather expected assignments, submitted rubrics, test results and source comments. Use the approved criterion identifiers and versions to align evidence.
2. Open a recruiter-only preview with criteria as rows and candidates as columns. Show up to four candidates at a time and allow navigation across the full set. Display human scores and attributed comment excerpts linked to the reports. Show score differences only where assessors rated the same criterion on a comparable scale. Flag incompatible revisions. Never rank, recommend or infer a missing score.
3. If a rubric is missing, still show the preview. Mark the affected cells as pending and name the assigned assessor to contact. If nobody is assigned, flag the assignment gap. Keep pending, N/A and a recorded score distinct. The preview sends no reminders and changes no decision.
4. Chat announces readiness and opens or links to the preview. Only the recruiter can send a reviewed, dated packet from the interface for HR and manager review. Chat cannot transmit the packet, even on request. A pending mandatory evaluation still blocks final closure. Revisions follow the existing joint approval rules.

### Final review by criterion

After the recruiter sends the evaluation packet, HR and the hiring manager open the same candidate and rubric version. The original assessor evaluation stays intact. Repeat the following review for every applicable criterion of each candidate in the final review.

| Contributor | What they enter | What the comparison shows |
|---|---|---|
| Operational assessor | Existing human rating of 1–5 or N/A and observations in the assessment form | Original score, note and source report for the assigned criterion. Preserve the existing rubric average. |
| Hiring manager | A percentage from 0% to 100% and a written note for each criterion | The manager’s assessment of how well the candidate meets that criterion and why. |
| HR director | A separate percentage from 0% to 100% and a written note for each criterion | HR’s independent assessment and supporting reasoning. |

- **Entry and access.** Only the authorized hiring manager and HR director can write percentage reviews, each only their own. A value of 0% is valid. A missing value remains pending. Save incomplete drafts privately. Require a valid percentage and nonblank note for every applicable criterion to submit a review. Preserve assessor N/A as recorded. A missing required assessment needs follow-up, never an inferred score. The reviewer’s marks remain internal to the authorized final reviewers, outside candidate, assessor and recruiter views and chat.
- **Traceability.** Store application, criterion, job profile and rubric versions, packet revision, reviewer identity and role, percentage, note and timestamp. Preserve prior submitted revisions. A change to submitted review evidence invalidates approvals on the earlier revision. Show pending reviews explicitly.
- **Comparison.** Show submitted notes, assessor observations and links to permitted reports side by side. Axum calculates the absolute gap in percentage points between the manager and HR only when both marks are present and comparable. Never convert the assessor’s 1–5 rating into a percentage. For different criteria or incompatible rubric versions, mark the records as not comparable.
- **Points to verify.** HR can ask the assistant to group disagreements by criterion, cite the conflicting remarks and identify specific evidence to check, including conflicts between the manager and assessor even when the two percentages agree. HR can record a clarification or request a focused follow-up. The assistant cannot write marks or notes, invent evidence, rank candidates or recommend a hiring outcome.
- **Decision.** No combined percentage, threshold or automatic vote. A submitted review is separate from an approval. Require both submitted reviews for candidates under final review before sign-off. Preserve joint approval of the exact hire or no-hire proposal and HR-only recording. A no-hire case with no final candidates requires no fictitious ratings.

**Illustrative row.** For SQL validation the assessor gives 4/5 after a correct join. The manager gives 65% because duplicate rows were not checked. HR gives 85% because the submitted output reconciled. The difference is 20 percentage points between HR and the manager. HR should check whether the exercise contained duplicate keys and whether the candidate tested for them. No score is changed by the assistant.

### Reconstruct a past recruitment from the audit log

- **Question.** Samira asks “How did the Data Analyst recruitment go in June?” or “Comment s’est déroulé le recrutement de l’analyste de données en juin ?” Open the same read-only history from the campaign timeline or the assistant.
- **Identify the campaign.** Match the position and activity period only within campaigns whose audit logs the requester may read. For multiple years, sites or campaigns, offer authorized choices with year, location and reference. Do not guess. A campaign question uses June to find the recruitment and returns its full dated history, with events outside June clearly labeled. A request for decisions *during June* returns only that period.
- **Reconstruct from records.** Axum returns every authorized decision in chronological order from the audit log, including superseded decisions, separate approvals and HR’s final recording. Fetch all pages. Do not infer a timeline from CV similarity or just the most recent records. Show the selected campaign, time range, outcome and any limits on coverage.
- **Cite every decision.** Display the decision, recorded reason when present, author and role, timestamp, job profile version in force at that event and a link to the source event and historical profile where permitted. Use “Profile not yet created” for earlier events and “Not recorded” for missing metadata. Never substitute today’s profile or silently fill gaps.
- **Respect existing permissions.** Require explicit audit-log access to that campaign, even for someone who can see its tracker. Check before discovery, retrieval and model context, and again for follow-ups, stored answers and links. Do not disclose restricted matches, counts or metadata. No new roles receive log access. Any expansion beyond existing permissions needs team validation. The assistant makes no recruitment changes.

### Experience and delivery

- Share internal navigation, forms, trackers, tables, confirmation cards and AI panels across the role spaces. Use Tailwind, shadcn/ui, TanStack Query and Table, React Hook Form with Zod, PDF.js, FullCalendar and accessible status indicators. Support desktop and mobile candidate tracking with a horizontal or vertical timeline as space allows.
- Build screens in code first. Translate them into a clickable Figma prototype organized by role, including reusable components, instances, variants, desktop and mobile candidate frames, selectable matches, before-and-after cards, per-skill scheduling conflicts, on-demand questions, incomplete summaries, the final criterion comparison, cited history with ambiguous matches, handoffs and recovery.
- Prepare six demo-only accounts, repeatable seeded campaigns at different stages, local reset instructions, a test email inbox and hosted staging with authorized or synthetic records. Keep demonstration shortcuts disabled outside the demo environment.

## Testing Decisions

**Primary test boundary:** exercise the running application from six independent browser sessions with Playwright. Assert what a user can see, change and retrieve after refresh. Check the other participant's view after each handoff. Use focused API checks for authorization, concurrent requests and retrieval evidence that the browser alone cannot establish. Avoid assertions about internal functions, prompt wording, SQL layout or graph traversal.

**Prior art:** the repository has a planning backlog and acceptance checklist, with no executable application test suite yet. Use those scenarios and the stakeholder interviews as the starting fixtures. The following are acceptance targets, not claims of passing tests.

1. **Requests and launch.** Submit three positions across two locations, clarify a field, revise it and approve. Verify the manager tracker and recruiter task. Repeat with denial. Attempt early launch through the API and confirm rejection.
2. **Version history and applications.** Apply under V1 and screen under V2. Verify the original badge, human decision and version counts. Re-import the same 400 PDFs and confirm stable identities. Verify two applications belonging to one candidate never exchange files or outcomes on desktop or mobile.
3. **Evidence retrieval.** Ask in English about banking and Power BI across English and French CVs. Verify the page highlight and limits of each claim. CV-0047 separates telecom reporting from an e-banking survey on page 1. CV-0162 separates banking scripts on page 1 from a Power BI attrition project on page 2. CV-0311 lists the tool on page 1 and banking analysis on page 2. None of those passages alone establishes combined usage.
4. **Retrieval benchmark.** Review 20–30 representative queries with labeled passages, including no-evidence and cross-language cases. Report precision, recall on reviewed material, citation accuracy, unsupported claims and latency. Distinguish retrieval relevance from hiring judgment.
5. **Scheduling and chatbot.** Cancel a preview and verify no appointment changes or emails. Race two confirmations for the same slot. Only one succeeds. Force a stale proposal, approve the revised plan twice and verify each invitation is sent once. Confirm a replacement time and verify no reminders or no-shows for the previous one.
6. **Human assessments and access.** Save a draft and submit 4, 5 and N/A. Expect 4.5. All N/A produces no average. After completion, reassignment, cancellation or closure, deny new access through direct file requests, search and old chat citations. HR retains the historical report.
7. **Decision controls.** Block unilateral closure, change an approved proposal, request further evaluation and verify fresh sign-off. Fill one vacancy, keep others open, then close the remainder by joint no-hire approval. Reconstruct each event in HR's timeline.
8. **Failure and abuse cases.** Deny cross-campaign reads and unauthorized writes. Verify that instructions embedded in a synthetic CV trigger no action. Check that unauthorized text never reaches the model. Disconnect Qwen and complete the manual workflow. Confirm the Figma prototype is navigable across roles.
9. **Assistant boundaries.** Confirm that a manager’s incomplete statement produces an editable request with no invented fields. Verify that the recruiter can write the posting and select sourcing channels with the model disconnected and cannot delegate either task through chat. Compare editable search filters with cited results, including a training-only counterexample. Verify chat and UI have the same access rules, side effects and audit history. Revoked permissions must block a previously prepared write.
10. **Chat behavior.** Give two authorized candidates the same name and add an unauthorized match. Show only the two permitted choices with job and date. Request all known missing details together. A status query links to the tracker. Dismissing a card changes nothing. Confirming a cancellation retires only the selected appointment. Changing a named assessor ends the previous assignment’s access. Assessor chat cannot modify records.
11. **Scheduling alternatives.** With two candidates and two skills, propose four non-overlapping interviews. Verify skill, availability and workload explanations. Test a same-time qualified substitute, then a fallback in the last eligible slot, an entirely blocked period and a partial plan. Check no writes before confirmation. Preserve unaffected appointments and require candidate reconfirmation only for changed times.
12. **HR summary.** Use comparable scores from two assessments, an incompatible revision, an explicit N/A and a missing report. Verify the differences, attribution, pending cells and follow-up names against source records. No ranking, guessed score, automatic reminder or chat transmission is allowed. Confirm recruiter-only delivery from the interface.
13. **Optional questions.** Confirm scheduling and verify no questions appear automatically. A request for one assigned criterion returns optional suggestions only for that criterion. Deny cross-assignment access. Verify the rubric, scores and interview record remain unchanged.
14. **Cited history.** Query June in French and English. Compare every cited decision with the authorized log, including earlier profile versions, revisions, separate approvals and the final recording. Test several matches, an empty result, gaps and revoked access. A tracker alone does not authorize this feature.
15. **Percentage reviews.** Test two criteria on one application and the same candidate on another opening. Preserve the original 1–5 ratings. Accept 0% and 100%, reject values outside that range and block submission with blank notes. Verify independent ownership and denial through UI, API and chat.
16. **Decision support.** Verify the 65% and 85% example shows a 20-point gap beside an unchanged 4/5. Check missing or incompatible evidence, equal percentages with conflicting comments, and follow-up requests. Saving or submitting a review never approves a hire. A revised submitted review requires fresh sign-off. A no-hire with no finalists needs no scores.

## Out of Scope

- LLM drafting or rewriting of job descriptions, AI channel recommendations and chat submission of sourcing strategies.
- Public job publishing, collecting new applications, a public job board and native mobile apps.
- Automated hiring or rejection, AI suitability percentages, automated scoring, AI-conducted interviews, unsolicited interview questions and blind screening.
- Unconfirmed assignments or replacements, emergency withdrawal controls and panel interviews. Skill-specific interviews are part of the standard evaluation. HR may request a follow-up.
- Automatic impact analysis or reassessment after a revision. Reviewers retain control.
- A separate vector database, model fine-tuning, autonomous agents per role, external calendar synchronization and SMS delivery.
- Team assignments and division of labor.

## Further Notes

- **First demonstrable outcome:** A manager submits a staffing request, HR questions one field, the manager revises it, HR approves and the recruiter sees exactly one next action. All views agree after refresh.
- **Design reference.** Doxa TC XIII — chatbot et orchestration (21 December 2026), pages 1–3. The two workflows use the project’s existing human decision and approval rules.
- **Early dependencies:** Verify the CV import and gateway capabilities while establishing the first workflow. The gateway's actual tool support, limits and retention terms remain unverified. Use synthetic inputs until external processing of confidential data is authorized.
- **Demo priorities:** Complete the nine-stage journey and demonstrate evidence retrieval plus confirmed, adaptive rescheduling. Demonstrate a summary with a missing report and a manual handoff to HR. Include manager form filling, editable natural-language filters, confirmed chat actions and HR disagreement review in the full experience. Dark mode and a command palette are optional polish.
- **HR demonstration.** Compare one criterion with three attributed views, open the evidence for a point to verify, then ask about the June Data Analyst recruitment and open a cited V1 decision after V2 exists.
- **Delivery evidence:** Show the running responsive app, interactive Figma prototype, benchmark results, six-account walkthrough, audit history and manual fallback. Explicitly identify seeded transitions during the demo.
