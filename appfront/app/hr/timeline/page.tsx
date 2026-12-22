"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

const TIMELINE = [
  {
    date: "10/12",
    who: "Manager",
    version: "Pre-profile",
    summary: "Request submitted",
    detail: "Initial request for 3 positions across Oran and Tlemcen.",
  },
  {
    date: "12/12",
    who: "HR Director",
    version: "Pre-profile",
    summary: 'Returned for clarification · "add responsibilities"',
    detail: "HR requested clear site assignments before launch.",
  },
  {
    date: "13/12",
    who: "Manager",
    version: "Pre-profile",
    summary: "Request completed",
    detail: "Added responsibilities and Oran/Tlemcen office details.",
  },
  {
    date: "13/12",
    who: "HR Director",
    version: "V1",
    summary: "Request approved · profile V1 locked",
    detail: "Launch authorized; profile V1 locked for evaluation.",
  },
  {
    date: "20/12",
    who: "Recruiter",
    version: "V1",
    summary: "Rejected 14 applications · reasons attached",
    detail: "Screening documented for auditability.",
  },
  {
    date: "05/01",
    who: "Evaluator 1",
    version: "V1",
    summary: "Evaluation submitted · rubric V1",
    detail: "Interview rubric completed for shortlisted candidates.",
  },
  {
    date: "10/01",
    who: "HR + Manager",
    version: "V1",
    summary: "Decision approved: Candidate A",
    detail: "Dual approval recorded by HR Director.",
  },
];

export default function HrTimelinePage() {
  const [whoFilter, setWhoFilter] = useState("all");
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const filtered = TIMELINE.filter(
    (item) => whoFilter === "all" || item.who === whoFilter
  );

  return (
    <DoxaShell defaultRole="hrd">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          HR · Decision timeline (rebuild a process)
        </h1>

        <div className="flex flex-wrap gap-[8px]">
          <span className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]">
            Posting: Account Manager
          </span>
          <select
            aria-label="Filter by actor"
            value={whoFilter}
            onChange={(e) => setWhoFilter(e.target.value)}
            className="cursor-pointer rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#002150] outline-none"
          >
            <option value="all">Who: all</option>
            <option value="Manager">Manager</option>
            <option value="HR Director">HR Director</option>
            <option value="Recruiter">Recruiter</option>
            <option value="Evaluator 1">Evaluator 1</option>
          </select>
        </div>

        <div className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          {filtered.map((item, idx) => (
            <div
              key={`${item.date}-${item.summary}`}
              className="border-b border-[#F1E4E7] pb-2 last:border-b-0"
            >
              <div className="flex flex-wrap items-center gap-[12px]">
                <span className="w-[56px] text-[13px] font-bold text-[#7A1F3D]">
                  {item.date}
                </span>
                <span className="w-[120px] text-[13px] font-bold text-[#002150]">
                  {item.who}
                </span>
                <span className="rounded-[8px] bg-[#F1E4E7] px-2 py-0.5 text-[11px] font-bold text-[#7A1F3D]">
                  {item.version}
                </span>
                <span className="min-w-[220px] flex-1 text-[13px] text-[#002150]">
                  {item.summary}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedIndex(expandedIndex === idx ? null : idx)
                  }
                  className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[8px] text-[13px] font-bold text-[#7A1F3D]"
                >
                  {expandedIndex === idx ? "Hide" : "Details"}
                </button>
              </div>
              {expandedIndex === idx && (
                <p className="mt-2 rounded-[10px] bg-[#F1E4E7]/45 px-3 py-2 text-[12px] text-[#002150]">
                  {item.detail}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </DoxaShell>
  );
}
