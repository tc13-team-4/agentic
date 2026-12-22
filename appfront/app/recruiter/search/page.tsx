"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

interface CandidateMatch {
  id: string;
  name: string;
  pdfRef: string;
  badge: "STRONG" | "PARTIAL";
  evidence: string;
  why: string;
  cvExcerpt: string;
}

const MATCHES: CandidateMatch[] = [
  {
    id: "m1",
    name: "Candidate 1 (CV-0047)",
    pdfRef: "Page 1 · Telecom & e-banking",
    badge: "STRONG",
    evidence: "Power BI: 2 years on a bank dashboard project",
    why: "Direct banking analytics + production Power BI dashboards.",
    cvExcerpt:
      "2023–2025 · Data Analyst at Maghreb Bank — Built executive Power BI dashboards tracking credit risk and branch KPIs.",
  },
  {
    id: "m2",
    name: "Candidate 2 (CV-0311)",
    pdfRef: "Page 1–2 · Skills & banking indicators",
    badge: "PARTIAL",
    evidence: "Power BI listed in skills, no verified banking project use",
    why: "Combined claim remains unconfirmed from CV text.",
    cvExcerpt:
      "Page 1: Power BI listed under tools. Page 2: Analysis of banking indicators (tool not specified).",
  },
  {
    id: "m3",
    name: "Candidate 3 (CV-0162)",
    pdfRef: "Page 1–2 · French CV",
    badge: "STRONG",
    evidence: "Scripts bancaires (Page 1) + attrition RH (Page 2)",
    why: "French evidence supports both topics across separate projects.",
    cvExcerpt:
      "Page 1: Scripts de transactions bancaires. Page 2: Projet d'analyse de l'attrition des employés.",
  },
];

export default function RecruiterSearchPage() {
  const [query, setQuery] = useState(
    "Which CVs mention Power BI and banking? Show whether Power BI was used on the banking project."
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(["m1"]);
  const [activeId, setActiveId] = useState<string>("m1");
  const [rejectReason, setRejectReason] = useState("Skill gap");
  const [rejectComment, setRejectComment] = useState("");
  const [actionLog, setActionLog] = useState<string | null>(null);

  const activeCandidate =
    MATCHES.find((m) => m.id === activeId) ?? MATCHES[0];

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  return (
    <DoxaShell defaultRole="recruiter">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          Recruiter · AI search with evidence
        </h1>

        <div className="rounded-[14px] border border-[#BB8E9B] bg-[#FDFDFD] p-[12px]">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full text-[14px] text-[#002150] outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-[8px]">
          {[
            "Banking: required",
            "Power BI: required",
            "Distinguish project use vs listed skill",
          ].map((chip) => (
            <span
              key={chip}
              className="rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-[10px] py-[4px] text-[11px] font-bold text-[#7A1F3D]"
            >
              {chip}
            </span>
          ))}
        </div>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_340px]">
          <section className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[14px] font-bold text-[#002150]">
              Retrieved evidence (3 shown · bilingual EN/FR)
            </h2>

            {MATCHES.map((m) => {
              const checked = selectedIds.includes(m.id);
              const isFocused = activeCandidate.id === m.id;
              return (
                <div
                  key={m.id}
                  onClick={() => setActiveId(m.id)}
                  className={`cursor-pointer rounded-[14px] bg-[#FDFDFD] p-[10px] shadow-[0px_4px_12px_0px_rgba(0,33,80,0.06)] ${
                    isFocused
                      ? "border-2 border-[#7A1F3D]"
                      : "border border-[#F1E4E7]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] font-bold text-[#002150]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(m.id)}
                        className="accent-[#7A1F3D]"
                      />
                      {m.name}
                    </label>
                    <span className="rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-[8px] py-[3px] text-[11px] font-bold text-[#7A1F3D]">
                      {m.badge}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[#002150]">{m.evidence}</p>
                  <p className="mt-1 text-[11px] font-bold text-[#7A1F3D]">
                    {m.pdfRef} · {m.why}
                  </p>
                </div>
              );
            })}

            <div className="flex flex-wrap gap-[8px] pt-2">
              <button
                type="button"
                onClick={() =>
                  setActionLog(
                    `Shortlisted ${selectedIds.length} candidate(s) and forwarded to evaluation.`
                  )
                }
                className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD]"
              >
                Shortlist selected ({selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!rejectComment.trim()) {
                    setActionLog(
                      "Rejection requires an individual reason + comment before saving to audit log."
                    );
                    return;
                  }
                  setActionLog(
                    `Rejected with reason "${rejectReason}" — saved in audit log.`
                  );
                }}
                className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]"
              >
                Reject with reason…
              </button>
            </div>
            {actionLog && (
              <p className="text-[12px] font-semibold text-[#7A1F3D]">
                {actionLog}
              </p>
            )}
          </section>

          <aside className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[14px] font-bold text-[#002150]">
              {activeCandidate.name} · Cited passage
            </h2>
            <div className="rounded-[12px] bg-[#F1E4E7]/45 p-3 text-[12px] text-[#002150]">
              {activeCandidate.cvExcerpt}
            </div>
            <div className="flex flex-col gap-2 rounded-[14px] border border-dashed border-[#BB8E9B] p-[10px]">
              <p className="text-[12px] text-[#002150]">
                Rejection reason is required and saved in the audit log.
              </p>
              <select
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="rounded-[8px] border border-[#BB8E9B] px-2 py-1 text-[12px]"
              >
                <option value="Skill gap">Skill gap</option>
                <option value="Missing domain experience">
                  Missing domain experience
                </option>
                <option value="Incomplete application">
                  Incomplete application
                </option>
              </select>
              <textarea
                rows={2}
                value={rejectComment}
                onChange={(e) => setRejectComment(e.target.value)}
                placeholder="Individual reason..."
                className="rounded-[8px] border border-[#BB8E9B] p-2 text-[12px]"
              />
            </div>
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
