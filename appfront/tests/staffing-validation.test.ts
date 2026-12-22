import assert from "node:assert/strict";
import test from "node:test";
import {
  attemptTransitionToReview,
  createDefaultStaffingDraft,
  summarizeVacanciesByLocation,
  validateStaffingDraft,
} from "../lib/staffing/validation";

test("default staffing draft has two Oran vacancies and one Tlemcen vacancy", () => {
  const draft = createDefaultStaffingDraft();
  const summary = summarizeVacanciesByLocation(draft.vacancies);

  assert.equal(summary.totalHeadcount, 3);
  assert.deepEqual(summary.byLocation, [
    { location: "Oran", count: 2 },
    { location: "Tlemcen", count: 1 },
  ]);
});

test("rejects zero or negative vacancy counts and missing conditional fields", () => {
  const draft = createDefaultStaffingDraft();
  draft.reason = "replacement";
  draft.replacedEmployee = "";
  draft.handoverDate = "";
  draft.vacancies[0].headcount = 0;

  const errors = validateStaffingDraft(draft);
  assert.ok(errors.replacedEmployee);
  assert.ok(errors.handoverDate);
  assert.ok(errors.vacancyErrors[draft.vacancies[0].id]?.headcount);
});

test("denies preview transition for non-manager roles and records decision", () => {
  const draft = createDefaultStaffingDraft();
  const result = attemptTransitionToReview("hrd", draft, [], "2026-12-22T00:00:00Z");

  assert.equal(result.ok, false);
  assert.match(result.deniedReason ?? "", /Access denied/);
  assert.equal(result.decisions.length, 1);
  assert.equal(result.decisions[0].outcome, "denied");
});

test("allows preview transition for valid manager draft and preserves unsent data", () => {
  const draft = createDefaultStaffingDraft();
  const result = attemptTransitionToReview("manager", draft, [], "2026-12-22T00:00:00Z");

  assert.equal(result.ok, true);
  assert.equal(result.decisions.length, 1);
  assert.equal(result.decisions[0].outcome, "allowed");
  assert.match(result.decisions[0].summary, /2 Oran, 1 Tlemcen/);
});
