"use client";

import { useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";

const PENDING_INTERVIEWS = [
  {
    id: "int-1",
    candidate: "Candidate A · Full-Stack Developer",
    skills: "Software architecture, Database skills, Reasoning",
    status: "Needs evaluator assignment",
    href: "/evaluator/internal/assign",
  },
  {
    id: "int-2",
    candidate: "Candidate B · Full-Stack Developer",
    skills: "Database skills, Reasoning",
    status: "Slot proposed · Tue 14:00 (conflict)",
    href: "/evaluator/internal/calendar",
  },
  {
    id: "int-3",
    candidate: "Candidate C · Backend Developer",
    skills: "API design, PostgreSQL",
    status: "Confirmed · Thu 10:00",
    href: "/evaluator/internal/calendar",
  },
];

export default function InternalEvaluatorPlanPage() {
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  return (
    <DoxaShell defaultRole="internal_evaluator">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Internal evaluator · Interviews to plan
          </h1>
          <button
            type="button"
            onClick={() =>
              setAiMessage(
                "AI proposed 3 conflict-free slots based on evaluator skill match and availability. Nothing is booked until you confirm."
              )
            }
            className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
          >
            Ask AI to plan all
          </button>
        </div>

        {aiMessage && (
          <p className="rounded-[12px] border border-[#BB8E9B] bg-[#F1E4E7]/60 px-4 py-2 text-[12px] font-bold text-[#7A1F3D]">
            {aiMessage}
          </p>
        )}

        <div className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          {PENDING_INTERVIEWS.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#F1E4E7] p-[14px]"
            >
              <div>
                <p className="text-[14px] font-bold text-[#002150]">
                  {item.candidate}
                </p>
                <p className="text-[12px] text-[#002150]/80">
                  Skills: {item.skills}
                </p>
                <p className="mt-1 text-[12px] font-bold text-[#7A1F3D]">
                  {item.status}
                </p>
              </div>
              <Link
                href={item.href}
                className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD]"
              >
                Plan
              </Link>
            </div>
          ))}
        </div>
      </div>
    </DoxaShell>
  );
}
