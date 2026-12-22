"use client";

import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";

const TASKS = [
  {
    title: "Review staffing request: Versatile Software Engineer (Oran ×2, Tlemcen ×1)",
    role: "Hiring Manager",
    stage: "Step 1 · Identification of the need",
    href: "/manager/requests/new",
  },
  {
    title: "Approve or request details on Account Manager request",
    role: "HR Director",
    stage: "Step 2 · Review and launch",
    href: "/hr/requests/review",
  },
  {
    title: "Screen 12 shortlisted applications with evidence",
    role: "Internal Recruiter",
    stage: "Step 6 · Preliminary screening",
    href: "/recruiter/search",
  },
  {
    title: "Resolve Tuesday 14:00 evaluator calendar conflict",
    role: "Internal Evaluator",
    stage: "Step 7 · Candidate evaluation",
    href: "/evaluator/internal/calendar",
  },
  {
    title: "Compare three perspectives on Candidate A",
    role: "HR Director & Manager",
    stage: "Step 9 · Final decision",
    href: "/decision/compare",
  },
];

export default function MyTasksPage() {
  return (
    <DoxaShell>
      <div className="flex flex-col gap-[14px]">
        <div className="flex items-center justify-between">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">My tasks</h1>
          <Link
            href="/pipeline"
            className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-[14px] py-[10px] text-[13px] font-bold text-[#7A1F3D]"
          >
            Back to pipeline
          </Link>
        </div>
        <div className="flex flex-col gap-[10px]">
          {TASKS.map((task) => (
            <div
              key={task.title}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]"
            >
              <div>
                <p className="text-[14px] font-bold text-[#002150]">
                  {task.title}
                </p>
                <p className="text-[12px] text-[#7A1F3D]">
                  {task.role} · {task.stage}
                </p>
              </div>
              <Link
                href={task.href}
                className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
              >
                Open task
              </Link>
            </div>
          ))}
        </div>
      </div>
    </DoxaShell>
  );
}
