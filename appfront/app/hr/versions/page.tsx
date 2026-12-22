"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

export default function HrVersionsPage() {
  const [v2State, setV2State] = useState<"pending" | "approved" | "reverted">(
    "pending"
  );

  return (
    <DoxaShell defaultRole="hrd">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          HR · Job description versions and rubric
        </h1>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_400px]">
          <section className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">Versions</h2>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#F1E4E7] p-[12px]">
              <div>
                <p className="text-[13px] font-bold text-[#002150]">
                  V1 · approved 10/12 by HR
                </p>
                <p className="text-[11px] text-[#7A1F3D]">
                  1 application · 1 acceptance
                </p>
              </div>
              <span className="rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-[8px] py-[3px] text-[11px] font-bold text-[#7A1F3D]">
                LOCKED · used by evaluators
              </span>
            </div>

            <div className="flex flex-col gap-[8px] rounded-[14px] border border-dashed border-[#BB8E9B] p-[12px] shadow-[0px_4px_12px_0px_rgba(0,33,80,0.06)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-bold text-[#002150]">
                  V2 · edited 14/12 by Recruiter
                </p>
                <span className="rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7] px-[8px] py-[3px] text-[11px] font-bold text-[#7A1F3D]">
                  {v2State === "pending"
                    ? "NEEDS RE-APPROVAL"
                    : v2State === "approved"
                      ? "APPROVED AS V2 (1 app · 0 acceptances)"
                      : "REVERTED TO V1"}
                </span>
              </div>
              <p className="text-[12px] text-[#002150]">
                Changed: &ldquo;3 years experience&rdquo; → &ldquo;2 years
                experience&rdquo;
              </p>
              <p className="text-[12px] font-bold text-[#7A1F3D]">
                ⚠ 2 evaluations already completed on V1 (preserved unchanged)
              </p>
              <div className="flex gap-[8px]">
                <button
                  type="button"
                  onClick={() => setV2State("approved")}
                  className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD]"
                >
                  Approve V2
                </button>
                <button
                  type="button"
                  onClick={() => setV2State("reverted")}
                  className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]"
                >
                  Revert to V1
                </button>
              </div>
            </div>
          </section>

          <aside className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Evaluation rubric (linked to V1)
            </h2>
            {[
              "Software architecture · weight 40%",
              "Database skills · weight 30%",
              "Reasoning · weight 20%",
              "Communication · weight 10%",
            ].map((row) => (
              <div
                key={row}
                className="rounded-[12px] border border-[#F1E4E7] p-[10px] text-[12px] text-[#002150]"
              >
                {row}
              </div>
            ))}
            <p className="pt-1 text-[12px] font-bold text-[#7A1F3D]">
              Same rubric for every candidate under this version.
            </p>
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
