"use client";

import { useState } from "react";
import Link from "next/link";
import { getRoleMeta, type DoxaRoleId } from "@/lib/workspace/roles";

interface CommandBarModalProps {
  open: boolean;
  onClose: () => void;
  role: DoxaRoleId;
}

const ROLE_CONFIG: Record<
  DoxaRoleId,
  {
    defaultQuery: string;
    suggestions: string[];
    previewTitle: string;
    lines: string[];
    canConfirmWrite: boolean;
    confirmLabel: string;
    href?: string;
    footerNote: string;
  }
> = {
  hrd: {
    defaultQuery: "Comment s'est déroulé le recrutement de l'analyste de données en juin ?",
    suggestions: [
      "June Data Analyst history",
      "Show disagreement on SQL",
      "Pending approvals",
    ],
    previewTitle: "Cited campaign history · Data Analyst (June)",
    lines: [
      "12/05 · Nassim · Request submitted (Pre-profile)",
      "10/06 · Samira B. · Profile V1 approved & locked",
      "18/06 · Inès · Screened 12 applications under V1",
    ],
    canConfirmWrite: false,
    confirmLabel: "Open audit timeline",
    href: "/hr/timeline",
    footerNote:
      "Read-only audit answer. No business records change when querying history.",
  },
  manager: {
    defaultQuery: "We need two backend developers in Algiers next month, with Rust and PostgreSQL",
    suggestions: [
      "Fill staffing request preview",
      "Check Account Manager status",
    ],
    previewTitle: "Editable staffing preview (no auto-submit)",
    lines: [
      "Role: Backend Developer · Count: 2 · Location: Algiers",
      "Skills: Rust, PostgreSQL (confirm which are Day-1 vs Learnable)",
      "Unstated duties & justification remain blank for your input.",
    ],
    canConfirmWrite: false,
    confirmLabel: "Open staffing form",
    href: "/manager/requests/new",
    footerNote:
      "Guided form helper only. Submission to HR remains an explicit manual action.",
  },
  recruiter: {
    defaultQuery: "Which CVs mention Power BI and banking? Show whether Power BI was used on the banking project.",
    suggestions: [
      "Power BI + banking project",
      "Show V1 applications",
      "Check missing evaluations",
    ],
    previewTitle: "Evidence-backed CV matches (Data Analyst)",
    lines: [
      "CV-0047 (Page 1): Telecom data + e-banking hackathon — separate experiences",
      "CV-0162 (Page 1–2, FR): Banking scripts + attrition project — separate contexts",
      "CV-0311 (Page 1–2): Power BI listed, banking indicators — usage unconfirmed",
    ],
    canConfirmWrite: false,
    confirmLabel: "Open evidence search",
    href: "/recruiter/search",
    footerNote:
      "Only shows authorized campaign CVs. Sending summaries to HR is manual from the workspace.",
  },
  internal_evaluator: {
    defaultQuery: "Reschedule Mehdi's Tuesday afternoon interviews",
    suggestions: [
      "Find qualified same-time substitute",
      "Propose conflict-free slots",
    ],
    previewTitle: "AI scheduling preview: 3 interviews affected. Confirm?",
    lines: [
      "Sarah (Marketing) · Tue 14:00 → Same time with Yacine K. (confirmation preserved)",
      "Candidate B · Tue 15:00 → Wed 14:00 (reconfirmation requested)",
      "Candidate C · Tue 16:00 → Thu 10:00 (reconfirmation requested)",
    ],
    canConfirmWrite: true,
    confirmLabel: "Confirm changes",
    footerNote:
      "Nothing is booked or notified until you confirm. Old slots will be retired.",
  },
  external_evaluator: {
    defaultQuery: "Summarize Candidate A's CV for Software architecture",
    suggestions: [
      "Summarize assigned CV",
      "Optional questions for Software architecture",
    ],
    previewTitle: "Read-only evidence summary (Candidate A · assigned)",
    lines: [
      "CV-0047 (Page 1): Designed modular services for regional payment gateway.",
      "Note: Operational Assessor chat is read-only — ratings must be entered on the sheet.",
    ],
    canConfirmWrite: false,
    confirmLabel: "Open interview sheet",
    href: "/evaluator/sheet",
    footerNote:
      "Assessor assistant is strictly read-only and scoped to your active assignments.",
  },
  candidate: {
    defaultQuery: "",
    suggestions: [],
    previewTitle: "Candidate workspace",
    lines: [
      "Internal AI assistant tools are disabled in the Candidate workspace.",
      "Use My applications or Interview details to confirm or reschedule your slot.",
    ],
    canConfirmWrite: false,
    confirmLabel: "Go to my applications",
    href: "/candidate/applications",
    footerNote: "Candidates never see internal notes, scores, or staff AI tools.",
  },
};

export function CommandBarModal({ open, onClose, role }: CommandBarModalProps) {
  const cfg = ROLE_CONFIG[role];
  const [query, setQuery] = useState(cfg.defaultQuery);
  const [confirmed, setConfirmed] = useState(false);
  const roleMeta = getRoleMeta(role);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#002150]/45 px-4 pt-20 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="AI Command Bar"
    >
      <div className="w-full max-w-[640px] rounded-[18px] bg-[#FDFDFD] p-[20px] shadow-[0px_8px_32px_0px_rgba(0,33,80,0.18)]">
        <div className="flex items-center gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[12px]">
          <span className="text-[12px] font-bold text-[#7A1F3D]">⌘K</span>
          <input
            type="text"
            disabled={role === "candidate"}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setConfirmed(false);
            }}
            placeholder={
              role === "candidate"
                ? "Assistant unavailable for candidates"
                : "Ask AI or preview an authorized action..."
            }
            className="w-full bg-transparent text-[14px] text-[#002150] outline-none disabled:text-[#BB8E9B]"
          />
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-[8px] px-2 py-1 text-[12px] font-bold text-[#BB8E9B] hover:bg-[#F1E4E7]/50 hover:text-[#7A1F3D]"
          >
            Esc
          </button>
        </div>

        {cfg.suggestions.length > 0 && (
          <>
            <p className="mt-3 text-[12px] font-bold text-[#002150]">
              Suggestions for {roleMeta.label}
            </p>
            <div className="mt-2 flex flex-wrap gap-[8px]">
              {cfg.suggestions.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setQuery(item);
                    setConfirmed(false);
                  }}
                  className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[12px] py-[8px] text-[12px] font-bold text-[#FDFDFD] transition hover:bg-[#641831]"
                >
                  {item}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="mt-3 flex flex-col gap-[8px] rounded-[14px] border border-dashed border-[#BB8E9B] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          <p className="text-[14px] font-bold text-[#002150]">
            {cfg.previewTitle}
          </p>
          {cfg.lines.map((line) => (
            <div
              key={line}
              className="rounded-[10px] border border-[#F1E4E7] bg-[#FDFDFD] p-[8px] text-[12px] text-[#002150]"
            >
              {line}
            </div>
          ))}

          {confirmed && (
            <p className="rounded-[10px] bg-[#F1E4E7] px-3 py-2 text-[12px] font-semibold text-[#7A1F3D]">
              Confirmed as {roleMeta.label}. Affected schedules updated once.
            </p>
          )}

          <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#002150] hover:bg-[#F1E4E7]/50"
            >
              Close
            </button>
            {cfg.canConfirmWrite ? (
              <button
                type="button"
                onClick={() => setConfirmed(true)}
                className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
              >
                {cfg.confirmLabel}
              </button>
            ) : cfg.href ? (
              <Link
                href={cfg.href}
                onClick={onClose}
                className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
              >
                {cfg.confirmLabel}
              </Link>
            ) : null}
          </div>
        </div>

        <p className="mt-3 text-[11px] text-[#BB8E9B]">{cfg.footerNote}</p>
      </div>
    </div>
  );
}
