"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

const SKILL_ASSIGNMENTS = [
  {
    id: "sa-1",
    skill: "Software architecture",
    evaluators: ["Nadia T. (External)", "Yacine K. (Internal)", "Samir B."],
  },
  {
    id: "sa-2",
    skill: "Database skills",
    evaluators: ["Karim M.", "Nadia T. (External)", "Meriem A."],
  },
  {
    id: "sa-3",
    skill: "Reasoning & problem solving",
    evaluators: ["Yacine K. (Internal)", "Lina R."],
  },
];

export default function InternalEvaluatorAssignPage() {
  const [selected, setSelected] = useState<Record<string, string>>({
    "sa-1": "Nadia T. (External)",
    "sa-2": "Karim M.",
    "sa-3": "Yacine K. (Internal)",
  });
  const [proposed, setProposed] = useState(false);

  return (
    <DoxaShell defaultRole="internal_evaluator">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Assign evaluators · Candidate A
          </h1>
          <button
            type="button"
            onClick={() => setProposed(true)}
            className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD]"
          >
            Confirm & propose schedule
          </button>
        </div>

        {proposed && (
          <p className="rounded-[12px] border border-[#BB8E9B] bg-[#F1E4E7]/60 px-4 py-2 text-[12px] font-bold text-[#7A1F3D]">
            Schedule proposal sent to assigned evaluators and Candidate A.
          </p>
        )}

        <div className="flex flex-col gap-[12px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          {SKILL_ASSIGNMENTS.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#F1E4E7] p-[12px]"
            >
              <div>
                <p className="text-[13px] font-bold text-[#002150]">
                  Skill to assess: {row.skill}
                </p>
                <p className="text-[12px] text-[#7A1F3D]">
                  Assigned: {selected[row.id]}
                </p>
              </div>
              <select
                value={selected[row.id]}
                onChange={(e) =>
                  setSelected((prev) => ({ ...prev, [row.id]: e.target.value }))
                }
                className="rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 py-1.5 text-[13px] font-bold text-[#002150]"
              >
                {row.evaluators.map((ev) => (
                  <option key={ev} value={ev}>
                    {ev}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>
    </DoxaShell>
  );
}
