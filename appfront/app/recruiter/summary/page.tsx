"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

const SUMMARY_ROWS = [
  { criterion: "Software architecture", a: "4 / 5", b: "3 / 5", c: "5 / 5" },
  { criterion: "Database skills", a: "3 / 5", b: "4 / 5", c: "Pending · Nadia T." },
  { criterion: "Reasoning", a: "5 / 5", b: "3 / 5", c: "4 / 5" },
  { criterion: "Weighted total", a: "78 / 100", b: "68 / 100", c: "Incomplete" },
];

export default function RecruiterSummaryPage() {
  const [sent, setSent] = useState(false);

  return (
    <DoxaShell defaultRole="recruiter">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Evaluation summary · Full-Stack Developer
          </h1>
          <button
            type="button"
            onClick={() => setSent(true)}
            className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
          >
            Send to HR
          </button>
        </div>

        {sent && (
          <p className="rounded-[12px] border border-[#BB8E9B] bg-[#F1E4E7]/60 px-4 py-2 text-[12px] font-bold text-[#7A1F3D]">
            Evaluation summary forwarded manually from workspace to HR Director
            & Hiring Manager.
          </p>
        )}

        <div className="overflow-x-auto rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          <table className="w-full min-w-[580px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#F1E4E7] text-[12px] font-bold text-[#7A1F3D]">
                <th className="py-2">Criterion (same rubric)</th>
                <th className="py-2">Candidate A</th>
                <th className="py-2">Candidate B</th>
                <th className="py-2">Candidate C</th>
              </tr>
            </thead>
            <tbody>
              {SUMMARY_ROWS.map((row) => (
                <tr
                  key={row.criterion}
                  className={`border-b border-[#F1E4E7]/60 last:border-b-0 ${
                    row.criterion === "Weighted total" ? "font-bold" : ""
                  }`}
                >
                  <td className="py-3 font-bold text-[#002150]">
                    {row.criterion}
                  </td>
                  <td className="py-3 text-[#002150]">{row.a}</td>
                  <td className="py-3 text-[#002150]">{row.b}</td>
                  <td
                    className={`py-3 ${
                      row.c.includes("Pending") || row.c === "Incomplete"
                        ? "font-bold text-[#7A1F3D]"
                        : "text-[#002150]"
                    }`}
                  >
                    {row.c}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </DoxaShell>
  );
}
