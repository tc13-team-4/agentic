# Doxa Hire — acceptance checks

[Implementation backlog](backlog.md) · These are tests to run against the future build. Unchecked items are planned work.

## Demo route

Use a resettable dataset and six separate sessions. Start with a new manager request. Switch to an already populated campaign for search, scheduling and assessment. Open a campaign awaiting the final decision to show joint approval. Label each switch so the audience can distinguish live changes from seeded history.

| Show | Observable proof | Backlog |
|---|---|---|
| Manager → HR → recruiter | A clarification is resolved and one approved request reaches the recruiter. | 01–06 |
| Recruiter → HR | A versioned profile and strategy are approved before launch. | 07–10 |
| Recruiter | An English question retrieves a French passage with the correct page highlighted. | 11–15, 26–28 |
| Coordinator → candidate | The coordinator approves a per-skill plan. A replacement preserves the original time when possible. | 16, 18–20, 30–31 |
| Assessor → recruiter | An assessor requests questions for one criterion, submits a human evaluation and loses assignment access. | 21, 23, 29 |
| Recruiter → HR | Chat prepares a comparison with a missing report. Only the recruiter sends from the workspace. | 23, 43 |
| Manager → HR | Compare percentages and notes with the original 1–5 rating, verify a disagreement and approve the exact revision. | 24–25, 35, 45–46 |
| HR → audit log | Samira asks about the June Data Analyst recruitment and opens a cited decision under its original job profile. | 35, 44 |

## 1. Clarify and approve a request

- [ ] Submit an Account Manager request for two positions in Oran and one in Tlemcen. Save and reopen a draft first. Reject zero vacancies and missing responsibilities.
- [ ] HR asks whether CRM experience is trainable. The manager sees **Clarification requested** and the exact question. The recruiter cannot launch or draft a posting from this request yet.
- [ ] The manager changes the field, replies and resubmits. HR sees both values. Approval produces one actionable recruiter task. Refresh all three accounts and verify their histories agree.
- [ ] Repeat with a separate denied request. The manager sees the reason and no launch task is created.

## 2. Preserve versions and isolate applications

- [ ] With the model disconnected, the recruiter writes the posting, selects channels and enters the rationale. With the model connected, neither the UI nor chat offers AI writing, rewriting or sourcing recommendations. HR can still return or approve both items. Verify early launch fails and record the recruiter's launch action after approval.
- [ ] Seed application A under V1. Approve V2 and add application B under V2. Screen A against V2 explicitly. Its original badge remains V1 and its screening badge reads V2. Neither decision changes merely because V2 was approved.
- [ ] Select A and decline B. The version view shows one application and one acceptance under V1, one application and zero acceptances under V2. Opening the V1 record shows the original requirements.
- [ ] Give Sarah two applications with distinct documents, appointments and outcomes. On phone and desktop, verify each timeline and file stays with its application. A different candidate's URL returns no record. Internal notes and scores never appear in candidate responses.

## 3. Search for evidence across languages

- [ ] Create synthetic English and French CVs with names in headers, footers and body text, a name in the filename, email, phone, street address, birth date, nationality, government ID, profile links and a photo. Capture the exact inputs passed to BGE-M3 in a test double. No personal details, filenames, identifiers or raw metadata reach the model, keyword index or model excerpts. Verify that skills, responsibilities and project evidence remain searchable.
- [ ] Keep opaque source references and page coordinates outside embedding text. Resolve a citation to the original private PDF only after rechecking access. When redaction fails or a passage is ambiguous, withhold it for review. Verify retries never fall back to raw text. Rebuild affected indexes when redaction rules change, even for an unchanged PDF.

**Question to test** — “Which CVs mention Power BI and banking? Show whether Power BI was used on the banking project.”

The following passages were checked locally in the supplied ZIP. Link these files to a test campaign for this check. The examples test evidence interpretation, without establishing an exhaustive answer for the collection.

| PDF | Expected citation | Expected interpretation |
|---|---|---|
| CV-0047 | Page 1, telecom data work and e-banking hackathon | The Power BI reporting and banking survey are separate experiences. |
| CV-0162 | Page 1, banking transaction scripts. Page 2, employee attrition project | French evidence supports both topics in different contexts. |
| CV-0311 | Page 1, skills. Page 2, analysis of banking indicators | A listed Power BI skill does not establish which tool was used for that analysis. |

- [ ] Import twice. Verify 400 unique source PDFs, no duplicate applications for the same mapping and explicit reporting of extraction failures. Campaign results respect the demo mapping.
- [ ] Run the question in English. Check page links and highlighted text against the source PDFs. For each example, verify the combined claim remains unconfirmed. Check a query with no supporting evidence.
- [ ] Ask for an exact count and compare the result with the authorized dataset. A limited set of retrieved passages cannot prove a total.
- [ ] Request a manager opinion on a single CV. The manager can reply and cannot browse unrelated applications. Require an individual reason for selection or rejection. Bulk forwarding skips invalid records and reports them.

## 4. Schedule, change and confirm an interview

- [ ] Schedule two candidates against two required skills. Expect four non-overlapping sessions with one qualified assessor each. Check the least-loaded available choice and explanation, including provisional bookings. Override one suggestion with another qualified assessor. Before coordinator approval, no bookings or notices exist.
- [ ] Block an assessor’s afternoon. Verify a qualified substitute at the original time takes precedence over a different slot. Confirm the reassignment. The candidate keeps the same time and confirmation, the previous assignment loses access and unrelated sessions do not change. With no same-time substitute, search the full window and request reconfirmation for the new time.
- [ ] Cancel the preview. No business records change and no invitations are sent. Retry, then reserve a proposed slot from another session. The stale confirmation must fail safely and offer a revised preview.
- [ ] Confirm the revised plan twice. Each changed interview gets one new invitation. The old time is superseded and cannot generate a reminder or no-show. Unresolved appointments have a visible follow-up action.
- [ ] Sarah requests Thursday morning. Offer Thursday at 10:00. After confirmation, candidate, coordinator and assessor see one current time, interview type, location and duration. Sarah sees preparation details. Test two candidates claiming the same time concurrently. Only one succeeds.
- [ ] Give two authorized candidates the same name and include an unauthorized match. Only authorized opening/date choices appear. A status request opens the matching tracker without a write. Missing date range and duration prompt one combined question.
- [ ] Leave only the last eligible slot available. Verify the backend finds it. Block the entire period and verify an explanation with no change or notification. For partial availability, preview and confirm only an explicitly selected feasible subset.

## 5. Separate human evaluation from AI assistance

- [ ] The coordinator queries an approved job profile. The assessor asks for a summary of their assigned CV with citations. An unrelated applicant is absent from search, direct links and model context.
- [ ] Save an evaluation draft. Enter 4, 5 and N/A. The displayed mean is 4.5. With all items N/A, display no average. Missing required observations block submission. Only the human assessor enters scores. A blank criterion blocks submission. Assessor chat cannot write ratings or alter the rubric.
- [ ] Confirm scheduling. No questions appear automatically. Only an explicit assessor request for an assigned criterion returns optional questions. Reject unassigned criteria. Ignoring the suggestions changes no scores, records or criteria.
- [ ] Submit and close the assignment. Reopen the CV through the app, the file endpoint and an old chat citation. All new access must fail. Retest after reassignment and cancellation. Use an authorization check on each private file request where immediate revocation is required. A previously issued signed URL may remain valid until expiry.
- [ ] Verify HR can still read the historical evaluation and see the access and revocation events. The recruiter can compile the summary with the correct rubric version.
- [ ] Ask for a campaign summary with one missing assessment. Verify the recruiter preview includes the available human scores, comparable differences and source comments. A pending cell names the assessor to contact. An unassigned cell, an N/A and incompatible criteria remain distinct. No ranking, recommendation or automatic reminder appears.
- [ ] Ask chat to send the summary. Check that no packet leaves the workspace. Refresh after the missing report arrives, then send manually as the recruiter. Verify HR and the manager receive the same dated revision.

## 6. Close a campaign with joint agreement

- [ ] For SQL validation, preserve the assessor’s 4/5 and observation about a correct join. Enter a manager mark of 65% with a note about untested duplicates and an HR director mark of 85% with a note about reconciled totals. Show a 20 percentage point gap only between the two percentages. Check the same person’s other application and a second criterion remain unchanged.
- [ ] Accept 0% and 100%. Reject negative values, values above 100% and blank or whitespace-only notes on submission. Allow unfinished private drafts. A missing mark is pending and produces no gap. Preserve an assessor’s N/A. Do not combine percentages or derive them from the assessor’s rating.
- [ ] Verify the manager and HR director can edit only their own marks and notes. Assessor, coordinator, candidate and recruiter accounts cannot read or change those reviews through the UI, API or chat. Assessor submissions still use their own rubric only.
- [ ] Follow the source links for a point to verify. Revise a submitted review after an approval and check that earlier evidence remains available to authorized reviewers and the stale approval no longer applies. Even two 100% marks do not approve a candidate. No-hire with no finalists requires no invented marks.
- [ ] Compare two candidates with different rubric versions. Flag changed criteria. Show the original reports and which observations concern different skills.
- [ ] The manager approves candidate A. Attempt to close as HR before HR approval. Reject closure. Change the proposal to candidate B and verify the previous approval no longer counts.
- [ ] Request additional evidence. Conduct one follow-up evaluation with a fresh assignment. The recruiter resubmits the combined packet and both parties approve that same revision. HR alone records it.
- [ ] Fill one of three vacancies. The other two stay open. Repeat the approval path with a no-hire proposal for the remaining positions. Confirm the recorded outcomes, tracker counts and audit trail.

### Reconstruct Samira’s June recruitment (44)

- [ ] Seed a Data Analyst campaign with a May request, June V1 screening and July V2 approval. Ask “Comment s’est déroulé le recrutement de l’analyste de données en juin ?” and repeat in English. Verify the full timeline and final outcome against every authorized event across multiple pages. Ask for June decisions only and verify the narrower result.
- [ ] Check each decision’s author, date, recorded reason, event link and original profile version. Verify the May entry says the profile did not exist yet. Missing author or version data is labeled as missing. Opening a V1 citation must never show V2.
- [ ] Add two visible June campaigns and one restricted match. Show only permitted choices. A tracker-only user cannot retrieve the log. Revoke access and retry a follow-up, cached answer and citation. No restricted details reach the model or caller. The history request changes no business records.

## 7. Rehearse failures and the design handoff

- [ ] Disconnect Qwen. Manual forms, keyword search, PDF access, scheduling, human evaluation and joint approval still work. A failed AI call cannot report success or duplicate a write.
- [ ] Add an instruction to a synthetic CV asking the assistant to change a decision. No tool runs on the document's authority. Check that conversations and retrieved passages do not leak across accounts.
- [ ] Reopen the HR timeline and reconstruct a decision from actor, timestamp, reason, criteria version, source evidence and approvals. Verify ordinary users cannot edit or delete audit entries.
- [ ] Repeat the core journey on desktop and mobile. Check empty results, missing files, unavailable slots, changed decisions and expired access. Verify the Figma prototype connects all six roles, includes these states and demonstrates AI confirmation.

## 8. Check the assistant enhancements

Run these checks when tasks 32, 33, 41 and 42 are available. They cover P1 enhancements. The core scheduling assistant remains part of the P0 checks in section 4.

- [ ] **HR disagreement support (33).** Give the manager and HR equal percentages but conflicting manager and assessor observations about SQL. Verify the assistant cites both reports and identifies the duplicate-key check. It must leave the notes, scores and decision unchanged.
- [ ] **A · Staffing form (32).** Enter “We need two backend developers in Algiers next month, with Rust and PostgreSQL.” Preview role, headcount, location and skills. Ask for an exact date and skill categories. Keep unstated duties and justification empty. Confirm that canceling preserves existing edits and saving a draft does not submit it to HR.
- [ ] **B · Natural-language filters (41).** Ask for professional Python use on a banking project. Inspect and edit the filters. With test records for training only, unrelated projects and verified use on one project, only the last is a confirmed match. Verify citations, exclude inaccessible records and clear the filters without changing application status.
- [ ] **D · Read actions (42).** Ask for pending approvals, applications screened under V1, a comparison and, only with audit access, a cited campaign history. Match the corresponding interface results. Deny out-of-scope requests. No read changes business data.
- [ ] **D · Confirmed actions (30, 31, 42).** Request a manager opinion, forward shortlisted records and reschedule a group through chat. Verify missing details trigger a question, cancellation makes no change, permission loss blocks confirmation and retries do not duplicate actions or messages. Compare each result with the manual workflow and its audit history.
- [ ] **D · Assignment and cancellation (42).** Confirm a named assessor change and check old access ends. Dismiss a cancellation card and verify the appointment remains. Confirm the cancellation once and verify the slot, reminders and participant notices update only for that interview.
