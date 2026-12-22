"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

export default function CandidateInterviewPage() {
  const [slotStatus, setSlotStatus] = useState<
    "pending" | "confirmed" | "reschedule"
  >("pending");
  const [preferredDate, setPreferredDate] = useState("Thursday · 10:00 AM");

  return (
    <DoxaShell defaultRole="candidate">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          Candidate · Interview details (Sarah)
        </h1>

        <div className="flex max-w-[740px] flex-col gap-[12px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[18px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[#002150]">
              Digital Marketing Specialist
            </h2>
            <span className="rounded-[10px] bg-[#F1E4E7] px-3 py-1 text-[11px] font-bold text-[#7A1F3D]">
              {slotStatus === "confirmed"
                ? "CONFIRMED · PREVIOUS SLOT RETIRED"
                : slotStatus === "reschedule"
                  ? "ALTERNATIVE REQUESTED"
                  : "AWAITING CONFIRMATION"}
            </span>
          </div>

          <div className="grid gap-2 rounded-[12px] border border-[#F1E4E7] bg-[#F1E4E7]/25 p-3 text-[13px] text-[#002150] sm:grid-cols-2">
            <p>
              <strong>Current time:</strong> Thursday · 10:00 AM – 10:45 AM
            </p>
            <p>
              <strong>Duration:</strong> 45 minutes
            </p>
            <p>
              <strong>Interview type:</strong> Department Head & Operational
              Assessment
            </p>
            <p>
              <strong>Location:</strong> Oran Technopole — Building B, Room 204
            </p>
          </div>

          <div className="rounded-[12px] border border-dashed border-[#BB8E9B] p-3 text-[12px] text-[#002150]">
            <p className="font-bold text-[#7A1F3D]">Preparation details</p>
            <p className="mt-1">
              Bring 1 campaign case study you managed (metrics & channels). You
              will meet Nassim (Sales Manager) and Mehdi (Assessor). No written
              test is required for this session.
            </p>
          </div>

          {slotStatus === "reschedule" && (
            <div className="rounded-[10px] bg-[#F1E4E7]/45 p-3">
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Preferred alternative date & time
              </label>
              <input
                type="text"
                value={preferredDate}
                onChange={(e) => setPreferredDate(e.target.value)}
                className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 text-[13px]"
              />
            </div>
          )}

          <div className="flex flex-wrap gap-[8px] pt-1">
            <button
              type="button"
              onClick={() => setSlotStatus("confirmed")}
              className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD]"
            >
              Confirm Thursday 10:00 AM
            </button>
            <button
              type="button"
              onClick={() => setSlotStatus("reschedule")}
              className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[10px] text-[13px] font-bold text-[#7A1F3D]"
            >
              Request alternative date
            </button>
          </div>
        </div>
      </div>
    </DoxaShell>
  );
}
