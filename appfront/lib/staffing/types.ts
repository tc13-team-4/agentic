export type WorkspaceRole =
  | "manager"
  | "hrd"
  | "recruiter"
  | "internal_evaluator"
  | "external_evaluator"
  | "candidate";

export interface RoleOption {
  id: WorkspaceRole;
  label: string;
  shortLabel: string;
  canAuthorStaffingRequest: boolean;
}

export const WORKSPACE_ROLES: RoleOption[] = [
  {
    id: "manager",
    label: "Department Head (Hiring Manager)",
    shortLabel: "Hiring Manager",
    canAuthorStaffingRequest: true,
  },
  {
    id: "hrd",
    label: "Human Resources Department (HRD)",
    shortLabel: "HR Director",
    canAuthorStaffingRequest: false,
  },
  {
    id: "recruiter",
    label: "Internal Recruiter",
    shortLabel: "Recruiter",
    canAuthorStaffingRequest: false,
  },
  {
    id: "internal_evaluator",
    label: "Internal Evaluator",
    shortLabel: "Internal Eval",
    canAuthorStaffingRequest: false,
  },
  {
    id: "external_evaluator",
    label: "External Evaluator",
    shortLabel: "External Eval",
    canAuthorStaffingRequest: false,
  },
  {
    id: "candidate",
    label: "Candidate",
    shortLabel: "Candidate",
    canAuthorStaffingRequest: false,
  },
];

export type RequestReason = "replacement" | "new-position" | "activity-increase";

export type WorkMode = "onsite" | "hybrid" | "remote";

export type VacancyLocation = "Oran" | "Tlemcen" | "Algiers" | "Constantine";

export const VACANCY_LOCATIONS: VacancyLocation[] = [
  "Oran",
  "Tlemcen",
  "Algiers",
  "Constantine",
];

export interface VacancyItem {
  id: string;
  location: VacancyLocation;
  roleFocus: string;
  headcount: number | "";
  workMode: WorkMode;
  siteAddress: string;
  remoteNote: string;
}

export interface StaffingRequestDraft {
  title: string;
  department: string;
  reason: RequestReason;
  replacedEmployee: string;
  handoverDate: string;
  budgetCode: string;
  growthJustification: string;
  responsibilities: string;
  essentialSkills: string;
  trainableSkills: string;
  vacancies: VacancyItem[];
}

export interface VacancyValidationErrors {
  roleFocus?: string;
  headcount?: string;
  siteAddress?: string;
  remoteNote?: string;
}

export interface StaffingValidationErrors {
  title?: string;
  department?: string;
  replacedEmployee?: string;
  handoverDate?: string;
  budgetCode?: string;
  growthJustification?: string;
  responsibilities?: string;
  essentialSkills?: string;
  vacancies?: string;
  vacancyErrors: Record<string, VacancyValidationErrors>;
}

export interface DecisionRecord {
  id: string;
  timestamp: string;
  actorRole: WorkspaceRole;
  action: string;
  outcome: "allowed" | "denied";
  summary: string;
}
