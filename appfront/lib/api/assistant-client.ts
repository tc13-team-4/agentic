import axios from "axios";
import type { DoxaRoleId } from "@/lib/workspace/roles";

export type AssistantRole =
  | "manager"
  | "hr"
  | "recruiter"
  | "coordinator"
  | "assessor"
  | "candidate";

export interface AssistantMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AssistantChoice {
  label: string;
  detail: string;
  value: string;
}

export interface AssistantLink {
  label: string;
  href: string;
}

export interface AssistantBlock {
  kind: string;
  data: Record<string, unknown>;
}

export interface ChatTurn {
  messages: AssistantMessage[];
  choice?: string | null;
}

export interface ChatReply {
  message: string;
  choices: AssistantChoice[];
  links: AssistantLink[];
  blocks: AssistantBlock[];
}

const MANUAL_PATTERN =
  /\b(write|draft|create|prepare|generate|publish)\b.*\b(posting|job ad|job description|job post)\b|\b(choose|pick|select|suggest|recommend)\b.*\b(sourcing|channels?|job boards?)\b/i;

export function toAssistantRole(role: DoxaRoleId): AssistantRole {
  switch (role) {
    case "manager":
      return "manager";
    case "hrd":
      return "hr";
    case "recruiter":
      return "recruiter";
    case "internal_evaluator":
      return "coordinator";
    case "external_evaluator":
      return "assessor";
    case "candidate":
      return "candidate";
  }
}

export async function sendAssistantTurn(
  role: DoxaRoleId,
  turn: ChatTurn,
  token?: string
): Promise<ChatReply> {
  const aiBase = process.env.NEXT_PUBLIC_AI_BASE_URL;
  if (aiBase) {
    try {
      const { data } = await axios.post<ChatReply>(
        `${aiBase}/assistant/chat`,
        turn,
        {
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          timeout: 15000,
        }
      );
      return data;
    } catch {
      // Fall back to local contract-compatible assistant if AI server is offline
    }
  }

  return simulateContractReply(role, turn);
}

function simulateContractReply(role: DoxaRoleId, turn: ChatTurn): ChatReply {
  const lastUser =
    [...turn.messages].reverse().find((m) => m.role === "user")?.content ?? "";

  if (role === "candidate") {
    return {
      message: "Assistant tools are not available in the Candidate workspace.",
      choices: [],
      links: [{ label: "My applications", href: "/candidate/applications" }],
      blocks: [],
    };
  }

  if (MANUAL_PATTERN.test(lastUser)) {
    return {
      message:
        "I can’t write a job posting or choose sourcing channels. The recruiter does both in the workspace after HR approves the staffing request.",
      choices: [],
      links: [
        { label: "Open job posting editor", href: "/recruiter/posting" },
        { label: "Open search strategy", href: "/recruiter/strategy" },
      ],
      blocks: [],
    };
  }

  if (turn.choice?.startsWith("schedule:confirm")) {
    return {
      message:
        "Confirmed. Sarah keeps Thursday 10:00 AM with Yacine K., and 2 other sessions were moved to Wednesday/Thursday. Obsolete reminders retired.",
      choices: [],
      links: [{ label: "Open calendar", href: "/evaluator/internal/calendar" }],
      blocks: [],
    };
  }

  switch (role) {
    case "manager":
      return {
        message:
          "I extracted only the facts you stated. Unstated duties and justification remain empty. Which skills are required on Day 1 vs learnable?",
        choices: [
          {
            label: "Mark Rust & PostgreSQL as Day-1",
            detail: "2 positions · Algiers",
            value: "fill:day1",
          },
          {
            label: "Mark CRM tools as Learnable (~3 weeks)",
            detail: "Account Managers ×3",
            value: "fill:learnable",
          },
        ],
        links: [{ label: "Open staffing form", href: "/manager/requests/new" }],
        blocks: [
          {
            kind: "staffing_preview",
            data: {
              title: "Backend Developer",
              count: 2,
              location: "Algiers",
              skills: ["Rust", "PostgreSQL"],
            },
          },
        ],
      };

    case "recruiter":
      return {
        message:
          "Found 3 CVs mentioning Power BI and banking across the authorized campaign. Combined project usage is confirmed in CV-0047 only partially; CV-0311 lists Power BI separately.",
        choices: [
          {
            label: "Filter: verified project use only",
            detail: "1 confirmed match",
            value: "evidence:verified",
          },
          {
            label: "Show French CVs too",
            detail: "Includes CV-0162",
            value: "evidence:fr",
          },
        ],
        links: [
          { label: "Open CV evidence search", href: "/recruiter/search" },
          { label: "Browse applications", href: "/recruiter/applications" },
        ],
        blocks: [
          {
            kind: "citations",
            data: {
              items: [
                "CV-0047 (p.1): Telecom data + e-banking hackathon",
                "CV-0162 (p.1-2 FR): Scripts bancaires + attrition RH",
                "CV-0311 (p.1-2): Power BI listed; banking indicators unconfirmed",
              ],
            },
          },
        ],
      };

    case "internal_evaluator":
      return {
        message:
          "Mehdi is unavailable Tuesday afternoon. I found a qualified same-time substitute (Yacine K.) for Sarah, and two conflict-free slots for the remaining candidates.",
        choices: [
          {
            label: "Confirm proposed schedule",
            detail: "3 interviews · no double-booking",
            value: "schedule:confirm",
          },
          {
            label: "Search next week instead",
            detail: "Full window",
            value: "schedule:next_week",
          },
        ],
        links: [
          { label: "Open calendar", href: "/evaluator/internal/calendar" },
        ],
        blocks: [
          {
            kind: "schedule_diff",
            data: {
              changes: [
                "Sarah · Tue 14:00 → Same time (Yacine K.)",
                "Candidate B · Tue 15:00 → Wed 14:00",
                "Candidate C · Tue 16:00 → Thu 10:00",
              ],
            },
          },
        ],
      };

    case "external_evaluator":
      return {
        message:
          "Read-only summary for your assigned candidate (Candidate A, CV-0047 p.1): 4 years modular backend architecture & PostgreSQL. Assessor chat cannot write scores or modify the rubric.",
        choices: [
          {
            label: "Optional questions: Software architecture",
            detail: "Criterion 1 (40%)",
            value: "questions:arch",
          },
        ],
        links: [{ label: "Open interview sheet", href: "/evaluator/sheet" }],
        blocks: [],
      };

    case "hrd":
      return {
        message:
          "June Data Analyst recruitment: Nassim submitted in May (pre-profile), Samira approved Profile V1 on 10/06, Inès screened 12 CVs under V1 on 18/06. All citations preserved even after V2.",
        choices: [
          {
            label: "Filter: June decisions only",
            detail: "2 events in June",
            value: "history:june",
          },
          {
            label: "Inspect SQL disagreement (Candidate A)",
            detail: "Nassim 65% vs Samira 85%",
            value: "disagreement:sql",
          },
        ],
        links: [
          { label: "Open HR timeline", href: "/hr/timeline" },
          { label: "Compare 3 perspectives", href: "/decision/compare" },
        ],
        blocks: [],
      };
  }
}
