"use client";

import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";

const MY_INTERVIEWS = [
  {
    id: "ev-1",
    when: "Today · 14:00",
    candidate: "Candidate A · Full-Stack Developer",
    status: "Evaluation pending",
    href: "/evaluator/sheet",
    action: "Open sheet",
  },
  {
    id: "ev-2",
    when: "Tomorrow · 10:00",
    candidate: "Candidate B · Full-Stack Developer",
    status: "Confirmed",
    href: "/evaluator/sheet",
    action: "Fill form",
  },
  {
    id: "ev-3",
    when: "Thu · 15:00",
    candidate: "Candidate Z · Backend Developer",
    status: "Evaluation pending",
    href: "/evaluator/internal/calendar",
    action: "Request slot change",
  },
];

export default function EvaluatorInterviewsPage() {
  return (
    <DoxaShell defaultRole="external_evaluator">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          Evaluator · My interviews
        </h1>

        <div className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          <h2 className="text-[14px] font-bold text-[#002150]">To complete</h2>
          {MY_INTERVIEWS.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#F1E4E7] p-[12px]"
            >
              <div>
                <p className="text-[13px] font-bold text-[#002150]">
                  {item.when} · {item.candidate}
                </p>
                <span className="mt-1 inline-block rounded-[10px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-2 py-0.5 text-[11px] font-bold text-[#7A1F3D]">
                  {item.status}
                </span>
              </div>
              <Link
                href={item.href}
                className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD]"
              >
                {item.action}
              </Link>
            </div>
          ))}
          <p className="text-[12px] text-[#BB8E9B]">
            Access to a candidate file ends automatically after submission or
            reassignment.
          </p>
        </div>
      </div>
    </DoxaShell>
  );
}
