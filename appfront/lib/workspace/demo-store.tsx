"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { type DoxaRoleId } from "@/lib/workspace/roles";
import {
  doxaApi,
  type AccountRole,
  type ApiManagerRequest,
  type LoginResponse,
} from "@/lib/api/doxa-api";

export type RequestWorkflowStatus =
  | "clarification_requested"
  | "resubmitted"
  | "approved"
  | "denied";

export interface ApiSession {
  userId: string;
  name: string;
  apiRole: AccountRole;
  accessToken: string;
}

export interface SharedStaffingRequest {
  id: string;
  title: string;
  positionsSummary: string;
  reason: string;
  neededBy: string;
  responsibilities: string;
  day1Skills: string;
  learnableSkills: string;
  status: RequestWorkflowStatus;
  hrQuestion: string;
  managerReply: string;
  updatedAt: string;
}

export interface SharedAuditEvent {
  id: string;
  date: string;
  actor: string;
  version: string;
  summary: string;
  detail: string;
}

export interface DoxaDemoState {
  activeRole: DoxaRoleId;
  session: ApiSession | null;
  liveRequests: ApiManagerRequest[];
  staffingRequest: SharedStaffingRequest;
  auditLog: SharedAuditEvent[];
}

const STORAGE_KEY = "doxa-demo-state-v2";

export function createInitialDemoState(): DoxaDemoState {
  return {
    activeRole: "hrd",
    session: null,
    liveRequests: [],
    staffingRequest: {
      id: "req-account-managers",
      title: "Account Managers (3)",
      positionsSummary: "Oran ×2, Tlemcen ×1",
      reason: "Two new enterprise contracts in the western region",
      neededBy: "Start of next quarter",
      responsibilities:
        "Manage western enterprise accounts, renewals, and regional client onboarding.",
      day1Skills: "French + English fluent, Account management",
      learnableSkills: "CRM tools (~3 weeks)",
      status: "clarification_requested",
      hrQuestion:
        "Can CRM experience be learned after hiring, and which Oran office?",
      managerReply: "",
      updatedAt: "12/12 · 10:15",
    },
    auditLog: [
      {
        id: "evt-1",
        date: "12/12",
        actor: "Samira B. (HR Director)",
        version: "Pre-profile",
        summary: "Clarification requested on Account Managers ×3",
        detail:
          "Asked Nassim whether CRM tools experience is trainable and to confirm Oran site.",
      },
      {
        id: "evt-2",
        date: "10/12",
        actor: "Nassim (Hiring Manager)",
        version: "Pre-profile",
        summary:
          "Submitted staffing request: Account Managers ×3 (Oran ×2, Tlemcen ×1)",
        detail: "Reason: two new contracts in the west.",
      },
      {
        id: "evt-3",
        date: "13/12",
        actor: "Samira B. (HR Director)",
        version: "V1",
        summary: "Approved profile V1 & search strategy (Data Analyst)",
        detail: "Profile V1 locked for screening and evaluation.",
      },
      {
        id: "evt-4",
        date: "15/12",
        actor: "Inès (Internal Recruiter)",
        version: "V1",
        summary: "Shortlist of 12 candidates forwarded (Data Analyst)",
        detail: "Individual reasons documented for all screened CVs.",
      },
    ],
  };
}

interface DoxaDemoContextValue {
  state: DoxaDemoState;
  setActiveRole: (role: DoxaRoleId) => void;
  setApiSession: (login: LoginResponse, roleId: DoxaRoleId) => void;
  clearApiSession: () => void;
  syncManagerRequests: () => Promise<void>;
  submitManagerClarification: (
    reply: string,
    updatedLearnable: string
  ) => Promise<void>;
  recordHrRequestDecision: (
    decision: "approve" | "return" | "deny",
    comment: string
  ) => Promise<void>;
  appendAuditEvent: (event: Omit<SharedAuditEvent, "id">) => void;
  resetDemo: () => void;
}

const DoxaDemoContext = createContext<DoxaDemoContextValue | null>(null);

export function DoxaDemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DoxaDemoState>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          return JSON.parse(saved) as DoxaDemoState;
        }
      } catch {
        // Ignore storage errors
      }
    }
    return createInitialDemoState();
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage errors
    }
  }, [state]);

  function setActiveRole(role: DoxaRoleId) {
    setState((prev) => ({ ...prev, activeRole: role }));
  }

  function setApiSession(login: LoginResponse, roleId: DoxaRoleId) {
    setState((prev) => ({
      ...prev,
      activeRole: roleId,
      session: {
        userId: login.id,
        name: login.name,
        apiRole: login.role,
        accessToken: login.access_token,
      },
    }));
  }

  function clearApiSession() {
    setState((prev) => ({ ...prev, session: null, liveRequests: [] }));
  }

  async function syncManagerRequests() {
    if (!state.session?.accessToken) return;
    const rows = await doxaApi.listManagerRequests(state.session.accessToken);
    setState((prev) => ({ ...prev, liveRequests: rows }));
  }

  function appendAuditEvent(event: Omit<SharedAuditEvent, "id">) {
    setState((prev) => ({
      ...prev,
      auditLog: [{ ...event, id: `evt-${Date.now()}` }, ...prev.auditLog],
    }));
  }

  async function submitManagerClarification(
    reply: string,
    updatedLearnable: string
  ) {
    const nowLabel = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    if (state.session?.accessToken && state.liveRequests[0]) {
      const target = state.liveRequests[0];
      await doxaApi.updateManagerRequest(state.session.accessToken, target.id, {
        job_title: target.job_title,
        job_responsibility: target.job_responsibility,
        required_skills: [
          ...target.required_skills,
          `Learnable: ${updatedLearnable}`,
        ],
        number_of_positions: target.number_of_positions,
        additional_info: reply,
      });
      await syncManagerRequests();
    }

    setState((prev) => ({
      ...prev,
      staffingRequest: {
        ...prev.staffingRequest,
        learnableSkills: updatedLearnable,
        managerReply: reply,
        status: "resubmitted",
        updatedAt: `Today · ${nowLabel}`,
      },
      auditLog: [
        {
          id: `evt-${Date.now()}`,
          date: "Today",
          actor: state.session?.name || "Nassim (Hiring Manager)",
          version: "Pre-profile",
          summary: "Resubmitted Account Managers ×3 with clarification",
          detail: reply,
        },
        ...prev.auditLog,
      ],
    }));
  }

  async function recordHrRequestDecision(
    decision: "approve" | "return" | "deny",
    comment: string
  ) {
    const nowLabel = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    if (state.session?.accessToken && state.liveRequests[0]) {
      const targetId = state.liveRequests[0].id;
      if (decision === "approve") {
        await doxaApi.approveManagerRequest(
          state.session.accessToken,
          targetId,
          comment
        );
      } else if (decision === "return") {
        await doxaApi.returnManagerRequest(
          state.session.accessToken,
          targetId,
          comment
        );
      } else {
        await doxaApi.rejectManagerRequest(
          state.session.accessToken,
          targetId,
          comment
        );
      }
      await syncManagerRequests();
    }

    const nextStatus: RequestWorkflowStatus =
      decision === "approve"
        ? "approved"
        : decision === "return"
          ? "clarification_requested"
          : "denied";

    const actionSummary =
      decision === "approve"
        ? "Approved Account Managers ×3 — actionable task created for Inès (Recruiter)"
        : decision === "return"
          ? "Clarification requested on Account Managers ×3"
          : "Denied Account Managers ×3";

    setState((prev) => ({
      ...prev,
      staffingRequest: {
        ...prev.staffingRequest,
        status: nextStatus,
        hrQuestion:
          decision === "return" ? comment : prev.staffingRequest.hrQuestion,
        updatedAt: `Today · ${nowLabel}`,
      },
      auditLog: [
        {
          id: `evt-${Date.now()}`,
          date: "Today",
          actor: state.session?.name || "Samira B. (HR Director)",
          version: "Pre-profile",
          summary: actionSummary,
          detail: comment || "Approved for profile drafting (Step 3).",
        },
        ...prev.auditLog,
      ],
    }));
  }

  function resetDemo() {
    const fresh = createInitialDemoState();
    setState(fresh);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <DoxaDemoContext.Provider
      value={{
        state,
        setActiveRole,
        setApiSession,
        clearApiSession,
        syncManagerRequests,
        submitManagerClarification,
        recordHrRequestDecision,
        appendAuditEvent,
        resetDemo,
      }}
    >
      {children}
    </DoxaDemoContext.Provider>
  );
}

export function useDoxaDemo() {
  const ctx = useContext(DoxaDemoContext);
  if (!ctx) {
    throw new Error("useDoxaDemo must be used inside DoxaDemoProvider");
  }
  return ctx;
}
