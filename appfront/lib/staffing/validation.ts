import {
  WORKSPACE_ROLES,
  type DecisionRecord,
  type StaffingRequestDraft,
  type StaffingValidationErrors,
  type VacancyItem,
  type VacancyValidationErrors,
  type WorkspaceRole,
} from "./types";

export function createDefaultStaffingDraft(): StaffingRequestDraft {
  return {
    title: "Versatile Software Engineer",
    department: "Engineering & Digital Products",
    reason: "activity-increase",
    replacedEmployee: "",
    handoverDate: "",
    budgetCode: "",
    growthJustification:
      "Expansion of regional client onboarding and platform reliability initiatives across western sites.",
    responsibilities:
      "Design and maintain full-stack web services, collaborate with product and QA teams, and participate in code reviews and production support.",
    essentialSkills: "TypeScript, React / Next.js, REST APIs, SQL",
    trainableSkills: "Docker orchestration, Domain-specific HR compliance",
    vacancies: [
      {
        id: "vac-oran-1",
        location: "Oran",
        roleFocus: "Frontend & UI Systems",
        headcount: 1,
        workMode: "hybrid",
        siteAddress: "Oran Technopole — Building B",
        remoteNote: "",
      },
      {
        id: "vac-oran-2",
        location: "Oran",
        roleFocus: "Backend & API Integrations",
        headcount: 1,
        workMode: "onsite",
        siteAddress: "Oran Technopole — Building B",
        remoteNote: "",
      },
      {
        id: "vac-tlemcen-1",
        location: "Tlemcen",
        roleFocus: "QA & Release Automation",
        headcount: 1,
        workMode: "hybrid",
        siteAddress: "Tlemcen Innovation Hub — Floor 2",
        remoteNote: "",
      },
    ],
  };
}

export function createEmptyVacancy(index: number): VacancyItem {
  return {
    id: `vac-${Date.now()}-${index}`,
    location: "Oran",
    roleFocus: "",
    headcount: 1,
    workMode: "onsite",
    siteAddress: "",
    remoteNote: "",
  };
}

export function canAuthorRequest(role: WorkspaceRole): boolean {
  return (
    WORKSPACE_ROLES.find((r) => r.id === role)?.canAuthorStaffingRequest ??
    false
  );
}

export function getRoleLabel(role: WorkspaceRole): string {
  return WORKSPACE_ROLES.find((r) => r.id === role)?.label ?? role;
}

export function validateStaffingDraft(
  draft: StaffingRequestDraft
): StaffingValidationErrors {
  const errors: StaffingValidationErrors = {
    vacancyErrors: {},
  };

  if (!draft.title.trim()) {
    errors.title = "Job title is required.";
  }
  if (!draft.department.trim()) {
    errors.department = "Department is required.";
  }
  if (!draft.responsibilities.trim()) {
    errors.responsibilities = "Job responsibilities are required.";
  }
  if (!draft.essentialSkills.trim()) {
    errors.essentialSkills = "At least one essential skill is required.";
  }

  // Conditional fields based on request reason
  if (draft.reason === "replacement") {
    if (!draft.replacedEmployee.trim()) {
      errors.replacedEmployee =
        "Specify the departing role or employee being replaced.";
    }
    if (!draft.handoverDate.trim()) {
      errors.handoverDate = "Target handover date is required for replacements.";
    }
  } else if (draft.reason === "new-position") {
    if (!draft.budgetCode.trim()) {
      errors.budgetCode =
        "Budget approval code is required for a new position.";
    }
  } else if (draft.reason === "activity-increase") {
    if (!draft.growthJustification.trim()) {
      errors.growthJustification =
        "Business justification is required for an activity increase.";
    }
  }

  if (draft.vacancies.length === 0) {
    errors.vacancies = "Add at least one location vacancy.";
  } else {
    for (const vacancy of draft.vacancies) {
      const vErr: VacancyValidationErrors = {};

      if (!vacancy.roleFocus.trim()) {
        vErr.roleFocus = "Role focus is required.";
      }

      if (
        vacancy.headcount === "" ||
        typeof vacancy.headcount !== "number" ||
        !Number.isInteger(vacancy.headcount) ||
        vacancy.headcount < 1
      ) {
        vErr.headcount = "Count must be a positive whole number (at least 1).";
      }

      if (vacancy.workMode === "onsite" || vacancy.workMode === "hybrid") {
        if (!vacancy.siteAddress.trim()) {
          vErr.siteAddress =
            "Site or office address is required for onsite/hybrid roles.";
        }
      } else if (vacancy.workMode === "remote") {
        if (!vacancy.remoteNote.trim()) {
          vErr.remoteNote =
            "Remote eligibility or timezone note is required for remote roles.";
        }
      }

      if (Object.keys(vErr).length > 0) {
        errors.vacancyErrors[vacancy.id] = vErr;
      }
    }
  }

  return errors;
}

export function hasValidationErrors(errors: StaffingValidationErrors): boolean {
  const { vacancyErrors, ...topLevel } = errors;
  const hasTopLevel = Object.values(topLevel).some(Boolean);
  const hasVacancyErrors = Object.keys(vacancyErrors).length > 0;
  return hasTopLevel || hasVacancyErrors;
}

export function summarizeVacanciesByLocation(
  vacancies: VacancyItem[]
): { totalHeadcount: number; byLocation: Array<{ location: string; count: number }> } {
  const map = new Map<string, number>();
  let totalHeadcount = 0;

  for (const v of vacancies) {
    const count =
      typeof v.headcount === "number" && Number.isInteger(v.headcount) && v.headcount > 0
        ? v.headcount
        : 0;
    totalHeadcount += count;
    map.set(v.location, (map.get(v.location) ?? 0) + count);
  }

  const byLocation = Array.from(map.entries()).map(([location, count]) => ({
    location,
    count,
  }));

  return { totalHeadcount, byLocation };
}

export interface ReviewTransitionResult {
  ok: boolean;
  errors: StaffingValidationErrors;
  deniedReason?: string;
  decisions: DecisionRecord[];
}

export function attemptTransitionToReview(
  role: WorkspaceRole,
  draft: StaffingRequestDraft,
  existingDecisions: DecisionRecord[],
  timestamp = new Date().toISOString()
): ReviewTransitionResult {
  const emptyErrors: StaffingValidationErrors = { vacancyErrors: {} };

  if (!canAuthorRequest(role)) {
    const deniedReason = `Access denied: ${getRoleLabel(role)} cannot author or preview a staffing request. Switch to Hiring Manager.`;
    const decision: DecisionRecord = {
      id: `dec-${existingDecisions.length + 1}`,
      timestamp,
      actorRole: role,
      action: "Preview staffing request",
      outcome: "denied",
      summary: deniedReason,
    };
    return {
      ok: false,
      errors: emptyErrors,
      deniedReason,
      decisions: [decision, ...existingDecisions],
    };
  }

  const errors = validateStaffingDraft(draft);
  if (hasValidationErrors(errors)) {
    const decision: DecisionRecord = {
      id: `dec-${existingDecisions.length + 1}`,
      timestamp,
      actorRole: role,
      action: "Preview staffing request",
      outcome: "denied",
      summary:
        "Validation failed: fix missing required fields, conditional fields, or non-positive vacancy counts.",
    };
    return {
      ok: false,
      errors,
      decisions: [decision, ...existingDecisions],
    };
  }

  const { totalHeadcount, byLocation } = summarizeVacanciesByLocation(
    draft.vacancies
  );
  const locSummary = byLocation
    .map((item) => `${item.count} ${item.location}`)
    .join(", ");

  const decision: DecisionRecord = {
    id: `dec-${existingDecisions.length + 1}`,
    timestamp,
    actorRole: role,
    action: "Preview staffing request",
    outcome: "allowed",
    summary: `Preview generated for "${draft.title.trim()}" (${totalHeadcount} total: ${locSummary}).`,
  };

  return {
    ok: true,
    errors: emptyErrors,
    decisions: [decision, ...existingDecisions],
  };
}
