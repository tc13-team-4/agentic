"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

export default function InternalEvaluatorCalendarPage() {
  const [resolved, setResolved] = useState(false);

  return (
    <DoxaShell defaultRole="internal_evaluator">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Internal evaluator · Calendar with conflict
          </h1>
          <button
            type="button"
            onClick={() => setResolved(true)}
            className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD]"
          >
            {resolved
              ? "Conflict resolved ✓"
              : "Reassign or move to Wed 14:00"}
          </button>
        </div>

        <div className="grid gap-[10px] md:grid-cols-3">
          <div className="rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[14px] font-bold text-[#002150]">Tuesday</h2>
            <div
              className={`mt-3 rounded-[10px] p-3 text-[12px] ${
                resolved
                  ? "border border-[#F1E4E7] bg-[#F1E4E7]/30 text-[#BB8E9B]"
                  : "border-2 border-[#7A1F3D] bg-[#F1E4E7] text-[#7A1F3D]"
              }`}
            >
              <p className="font-bold">
                14:00 · Candidate B {resolved ? "(Moved)" : "(CONFLICT)"}
              </p>
              <p>Nadia T. double-booked with Oran sprint review.</p>
            </div>
          </div>

          <div className="rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[14px] font-bold text-[#002150]">Wednesday</h2>
            <div className="mt-3 rounded-[10px] border border-[#BB8E9B] bg-[#F1E4E7]/45 p-3 text-[12px] text-[#002150]">
              <p className="font-bold text-[#7A1F3D]">
                14:00 ·{" "}
                {resolved ? "Candidate B (Confirmed)" : "Suggested free slot"}
              </p>
              <p>Nadia T. + Yacine K. available · Room Oran-B</p>
            </div>
          </div>

          <div className="rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[14px] font-bold text-[#002150]">Thursday</h2>
            <div className="mt-3 rounded-[10px] border border-[#F1E4E7] bg-[#FDFDFD] p-3 text-[12px] text-[#002150]">
              <p className="font-bold">10:00 · Candidate C</p>
              <p>Confirmed · Online</p>
            </div>
          </div>
        </div>
      </div>
    </DoxaShell>
  );
}
