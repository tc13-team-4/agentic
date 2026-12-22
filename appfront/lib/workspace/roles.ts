import type { AccountRole } from "@/lib/api/doxa-api";

export type DoxaRoleId =
  | "hrd"
  | "manager"
  | "recruiter"
  | "internal_evaluator"
  | "external_evaluator"
  | "candidate";

export interface RoleNavLink {
  label: string;
  href: string;
}

export interface DoxaRoleMeta {
  id: DoxaRoleId;
  apiRole: AccountRole;
  label: string;
  actorName: string;
  defaultRoute: string;
  highlightedStage: number;
  links: RoleNavLink[];
}

export const DOXA_ROLES: DoxaRoleMeta[] = [
  {
    id: "hrd",
    apiRole: "hr_director",
    label: "HR Director",
    actorName: "Samira B.",
    defaultRoute: "/pipeline",
    highlightedStage: 9,
    links: [
      { label: "Approvals inbox", href: "/hr/inbox" },
      { label: "Review a request", href: "/hr/requests/review" },
      { label: "Profile & strategy", href: "/hr/strategy" },
      { label: "JD versions & rubric", href: "/hr/versions" },
      { label: "Decision timeline", href: "/hr/timeline" },
      { label: "Compare opinions", href: "/decision/compare" },
      { label: "Analytics", href: "/hr/analytics" },
    ],
  },
  {
    id: "manager",
    apiRole: "hiring_manager",
    label: "Hiring Manager",
    actorName: "Nassim",
    defaultRoute: "/manager/requests",
    highlightedStage: 1,
    links: [
      { label: "Request tracker", href: "/manager/requests" },
      { label: "New request", href: "/manager/requests/new" },
      { label: "Evaluation rubric", href: "/manager/rubric" },
      { label: "Shortlisted candidates", href: "/manager/shortlist" },
    ],
  },
  {
    id: "recruiter",
    apiRole: "internal_recruiter",
    label: "Internal Recruiter",
    actorName: "Inès",
    defaultRoute: "/recruiter/processes",
    highlightedStage: 6,
    links: [
      { label: "My hiring processes", href: "/recruiter/processes" },
      { label: "Applications & CVs", href: "/recruiter/applications" },
      { label: "AI search with evidence", href: "/recruiter/search" },
      { label: "Job posting editor", href: "/recruiter/posting" },
      { label: "Search strategy", href: "/recruiter/strategy" },
      { label: "Evaluation summary", href: "/recruiter/summary" },
    ],
  },
  {
    id: "internal_evaluator",
    apiRole: "internal_evaluator",
    label: "Internal Evaluator",
    actorName: "Yacine K.",
    defaultRoute: "/evaluator/internal/plan",
    highlightedStage: 7,
    links: [
      { label: "Interviews to plan", href: "/evaluator/internal/plan" },
      { label: "Assign by skill", href: "/evaluator/internal/assign" },
      { label: "Calendar & conflicts", href: "/evaluator/internal/calendar" },
    ],
  },
  {
    id: "external_evaluator",
    apiRole: "operational_assessor",
    label: "Operational Assessor",
    actorName: "Mehdi",
    defaultRoute: "/evaluator/interviews",
    highlightedStage: 7,
    links: [
      { label: "My interviews", href: "/evaluator/interviews" },
      { label: "Interview sheet", href: "/evaluator/sheet" },
    ],
  },
  {
    id: "candidate",
    apiRole: "candidate",
    label: "Candidate",
    actorName: "Sarah",
    defaultRoute: "/candidate/applications",
    highlightedStage: 7,
    links: [
      { label: "My applications", href: "/candidate/applications" },
      { label: "Interview details", href: "/candidate/interview" },
    ],
  },
];

export const SHARED_NAV_LINKS: RoleNavLink[] = [
  { label: "Pipeline home", href: "/pipeline" },
  { label: "My tasks", href: "/tasks" },
  { label: "Notifications", href: "/notifications" },
  { label: "Audit log", href: "/audit" },
];

export function getRoleMeta(roleId: DoxaRoleId): DoxaRoleMeta {
  return DOXA_ROLES.find((r) => r.id === roleId) ?? DOXA_ROLES[0];
}

export function fromAccountRole(apiRole: AccountRole): DoxaRoleMeta {
  return DOXA_ROLES.find((r) => r.apiRole === apiRole) ?? DOXA_ROLES[0];
}
