import type { components } from "@doxa/api-client";
import type { LucideIcon } from "lucide-react";
import {
  BriefcaseBusiness,
  CalendarDays,
  ClipboardCheck,
  Files,
  Inbox,
  UserRound,
} from "lucide-react";

export const roles = {
  manager: {
    label: "Department manager",
    title: "My requests",
    Icon: Files,
    empty: "No staffing requests",
    note: "Drafts, replies from HR and approved requests will appear here.",
  },
  hr: {
    label: "HR director",
    title: "Approval center",
    Icon: Inbox,
    empty: "Nothing awaiting review",
    note: "Submitted staffing requests will appear here for your decision.",
  },
  recruiter: {
    label: "Recruiter",
    title: "Recruitment campaigns",
    Icon: BriefcaseBusiness,
    empty: "No active campaigns",
    note: "When HR approves a request, you can start preparing the job posting here.",
  },
  coordinator: {
    label: "Coordinator",
    title: "Interview schedule",
    Icon: CalendarDays,
    empty: "No interviews scheduled",
    note: "Interviews will appear here once candidates and assessors are assigned.",
  },
  assessor: {
    label: "Assessor",
    title: "My assignments",
    Icon: ClipboardCheck,
    empty: "No assigned interviews",
    note: "Your interview details and evaluation forms will appear here.",
  },
  candidate: {
    label: "Candidate",
    title: "My applications",
    Icon: UserRound,
    empty: "No applications linked",
    note: "Applications linked to your email will appear here with their next steps.",
  },
} satisfies Record<
  Role,
  {
    label: string;
    title: string;
    Icon: LucideIcon;
    empty: string;
    note: string;
  }
>;
export type Role = components["schemas"]["Role"];
export function isRole(role: string): role is Role {
  return Object.hasOwn(roles, role);
}
