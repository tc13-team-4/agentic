"use client";

import { useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { getRoleMeta, type DoxaRoleId } from "@/lib/workspace/roles";
import { useDoxaDemo } from "@/lib/workspace/demo-store";

const STAGES_BY_JOB: Record<string, number[]> = {
  "Full-Stack Developer": [1, 1, 1, 1, 84, 12, 5, 2, 1],
  "Data Analyst": [1, 1, 2, 1, 300, 12, 4, 2, 0],
  "Account Managers (3)": [1, 1, 0, 0, 0, 0, 0, 0, 0],
};

const STAGE_LABELS = [
  "Need",
  "Review",
  "Profile",
  "Strategy",
  "Applications",
  "Screening",
  "Evaluation",
  "Summary",
  "Decision",
];

export default function PipelineHomePage() {
  const { state } = useDoxaDemo();
  const [role, setRole] = useState<DoxaRoleId>("hrd");
  const [jobFilter, setJobFilter] = useState("Full-Stack Developer");
  const [searchTerm, setSearchTerm] = useState("");

  const roleMeta = getRoleMeta(role);
  const counts = STAGES_BY_JOB[jobFilter] ?? STAGES_BY_JOB["Full-Stack Developer"];
  const reqStatus = state.staffingRequest.status;

  const roleActions: Record<
    DoxaRoleId,
    Array<{ title: string; subtitle: string; href: string }>
  > = {
    hrd: [
      {
        title: "Candidate A: final decision",
        subtitle: "Step 9 · compare 3 perspectives",
        href: "/decision/compare",
      },
      {
        title: "Candidate B: final decision",
        subtitle: "Step 8 · incomplete evaluation",
        href: "/decision/compare",
      },
      {
        title: `Request: ${state.staffingRequest.title}`,
        subtitle: `Step 2 · ${reqStatus.replace("_", " ")}`,
        href: "/hr/requests/review",
      },
    ],
    manager: [
      {
        title: `${state.staffingRequest.title} (${state.staffingRequest.positionsSummary})`,
        subtitle: `Step 2 · ${reqStatus.replace("_", " ")}`,
        href: "/manager/requests",
      },
      {
        title: "Draft a new multi-location request",
        subtitle: "Step 1 · Oran ×2, Tlemcen ×1",
        href: "/manager/requests/new",
      },
      {
        title: "Review shortlisted candidates",
        subtitle: "Step 6 · second opinion",
        href: "/manager/shortlist",
      },
    ],
    recruiter: [
      ...(reqStatus === "approved"
        ? [
            {
              title: "Draft posting & strategy: Account Managers ×3",
              subtitle: "Step 3 · Approved by Samira (ready to draft)",
              href: "/recruiter/posting",
            },
          ]
        : []),
      {
        title: "Pre-screen 300 CVs (Data Analyst)",
        subtitle: "Step 6 · Power BI + Banking evidence",
        href: "/recruiter/search",
      },
      {
        title: "Browse applications & private PDFs",
        subtitle: "Step 5 · V1 & V2 isolated",
        href: "/recruiter/applications",
      },
    ],
    internal_evaluator: [
      {
        title: "Assign assessors by skill",
        subtitle: "Step 7 · 5 interviews pending",
        href: "/evaluator/internal/assign",
      },
      {
        title: "Resolve calendar conflict (Tue 14:00)",
        subtitle: "Step 7 · Mehdi unavailable",
        href: "/evaluator/internal/calendar",
      },
    ],
    external_evaluator: [
      {
        title: "Complete interview sheet: Candidate A",
        subtitle: "Step 7 · Software architecture & Reasoning",
        href: "/evaluator/sheet",
      },
      {
        title: "Upcoming interviews (3 this week)",
        subtitle: "Step 7 · schedule",
        href: "/evaluator/interviews",
      },
    ],
    candidate: [
      {
        title: "Confirm interview time slot (Digital Marketing)",
        subtitle: "Step 7 · Thu 10:00 AM · Oran Technopole",
        href: "/candidate/interview",
      },
      {
        title: "Track my 2 applications (Marketing & Communications)",
        subtitle: "Step 5 · separate timelines & files",
        href: "/candidate/applications",
      },
    ],
  };

  const actions = roleActions[role].filter(
    (a) =>
      !searchTerm.trim() ||
      a.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.subtitle.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <DoxaShell activeRole={role} onRoleChange={setRole}>
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Recruitment pipeline
          </h1>
          <div className="flex flex-wrap items-center gap-[8px]">
            <select
              aria-label="Job posting filter"
              value={jobFilter}
              onChange={(e) => setJobFilter(e.target.value)}
              className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] outline-none"
            >
              <option value="Full-Stack Developer" className="bg-[#FDFDFD] text-[#002150]">
                Job posting: Full-Stack Developer
              </option>
              <option value="Data Analyst" className="bg-[#FDFDFD] text-[#002150]">
                Job posting: Data Analyst
              </option>
              <option value="Account Managers (3)" className="bg-[#FDFDFD] text-[#002150]">
                Job posting: Account Managers (3)
              </option>
            </select>
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search actions…"
              className="w-[170px] rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] text-[#002150] placeholder:text-[#BB8E9B] outline-none focus:border-[#7A1F3D]"
            />
          </div>
        </div>

        {/* 9-stage pipeline strip */}
        <div className="grid grid-cols-3 gap-[8px] sm:grid-cols-5 lg:grid-cols-9">
          {STAGE_LABELS.map((label, idx) => {
            const step = idx + 1;
            const isHighlighted = step === roleMeta.highlightedStage;
            return (
              <div
                key={label}
                className={`flex flex-col items-center gap-[4px] rounded-[14px] bg-[#FDFDFD] p-[10px] shadow-[0px_4px_12px_0px_rgba(0,33,80,0.06)] ${
                  isHighlighted
                    ? "border-2 border-[#7A1F3D]"
                    : "border border-[#F1E4E7]"
                }`}
              >
                <span className="text-[12px] text-[#BB8E9B]">{step}</span>
                <span className="text-[12px] font-bold text-[#7A1F3D]">
                  {label}
                </span>
                <span className="text-[16px] font-bold text-[#7A1F3D]">
                  {counts[idx]}
                </span>
              </div>
            );
          })}
        </div>

        <p className="text-[12px] text-[#7A1F3D]">
          Step highlighted = where{" "}
          <strong className="text-[#002150]">{roleMeta.label}</strong> acts.
          Counts update per selected campaign.
        </p>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_340px]">
          <section className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Needs my action ({actions.length})
            </h2>
            {actions.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[#BB8E9B]">
                No matching items for &ldquo;{searchTerm}&rdquo;.
              </p>
            ) : (
              actions.map((item) => (
                <div
                  key={item.title}
                  className="flex items-center justify-between gap-3 rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[12px] shadow-[0px_4px_14px_0px_rgba(0,33,80,0.07)]"
                >
                  <div>
                    <p className="text-[13px] font-bold text-[#002150]">
                      {item.title}
                    </p>
                    <p className="text-[12px] text-[#7A1F3D]">{item.subtitle}</p>
                  </div>
                  <Link
                    href={item.href}
                    className="shrink-0 rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
                  >
                    Open
                  </Link>
                </div>
              ))
            )}
          </section>

          <aside className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Recent decisions
            </h2>
            {state.auditLog.slice(0, 4).map((evt) => (
              <div
                key={evt.id}
                className="border-b border-[#F1E4E7]/70 pb-1.5 text-[12px] last:border-b-0"
              >
                <p className="font-semibold text-[#002150]">{evt.summary}</p>
                <p className="text-[#7A1F3D]">
                  {evt.actor} · {evt.date}
                </p>
              </div>
            ))}
            <Link
              href="/audit"
              className="mt-auto pt-2 text-[12px] font-bold text-[#7A1F3D] hover:underline"
            >
              View full audit log →
            </Link>
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
