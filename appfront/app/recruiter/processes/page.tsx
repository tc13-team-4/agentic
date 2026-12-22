"use client";

import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";

export default function RecruiterProcessesPage() {
  const { state } = useDoxaDemo();
  const req = state.staffingRequest;

  const accountManagerRow =
    req.status === "approved"
      ? {
          title: `${req.title} (${req.positionsSummary})`,
          step: "3 · Profile (Approved)",
          apps: "0",
          waitingOn: "Inès (Recruiter)",
          nextAction: "Draft posting & strategy",
          href: "/recruiter/posting",
          blocked: false,
        }
      : {
          title: `${req.title} (${req.positionsSummary})`,
          step: `2 · ${req.status.replace("_", " ")}`,
          apps: "0",
          waitingOn:
            req.status === "clarification_requested" ? "Nassim" : "Samira B.",
          nextAction: "Blocked until HR approves",
          href: "/manager/requests",
          blocked: true,
        };

  const processes = [
    accountManagerRow,
    {
      title: "Data Analyst",
      step: "6 · Screening",
      apps: "300",
      waitingOn: "Inès (Recruiter)",
      nextAction: "Review Power BI + Banking evidence",
      href: "/recruiter/search",
      blocked: false,
    },
    {
      title: "Full-Stack Developer",
      step: "7 · Evaluation",
      apps: "48",
      waitingOn: "Mehdi (Assessor)",
      nextAction: "Compile evaluation summary",
      href: "/recruiter/summary",
      blocked: false,
    },
    {
      title: "Digital Marketing",
      step: "5 · Applications",
      apps: "84",
      waitingOn: "Inès (Recruiter)",
      nextAction: "Browse applications & PDFs",
      href: "/recruiter/applications",
      blocked: false,
    },
  ];

  return (
    <DoxaShell defaultRole="recruiter">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Recruiter · All my hiring processes (Inès)
          </h1>
          <div className="flex gap-2">
            <Link
              href="/recruiter/applications"
              className="rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[10px] text-[13px] font-bold text-[#7A1F3D]"
            >
              Browse applications & PDFs
            </Link>
            <Link
              href="/recruiter/posting"
              className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
            >
              Edit job posting
            </Link>
          </div>
        </div>

        <div className="grid gap-[10px] sm:grid-cols-3">
          {[
            { count: req.status === "approved" ? 4 : 3, label: "Need my action" },
            { count: req.status === "resubmitted" ? 2 : 1, label: "Waiting for HR" },
            { count: 1, label: "Waiting for evaluators" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col gap-[6px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[12px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]"
            >
              <span className="text-[22px] font-bold text-[#7A1F3D]">
                {stat.count}
              </span>
              <span className="text-[12px] text-[#002150]">{stat.label}</span>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          <table className="w-full min-w-[680px] text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#F1E4E7] font-bold text-[#7A1F3D]">
                <th className="py-2">Job posting</th>
                <th className="py-2">Step</th>
                <th className="py-2">Applications</th>
                <th className="py-2">Waiting on</th>
                <th className="py-2">Next action</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {processes.map((p) => (
                <tr
                  key={p.title}
                  className="border-b border-[#F1E4E7]/60 last:border-b-0"
                >
                  <td className="py-3 font-bold text-[#002150]">{p.title}</td>
                  <td className="py-3 text-[#002150]/80">{p.step}</td>
                  <td className="py-3 text-[#002150]/80">{p.apps}</td>
                  <td className="py-3 text-[#002150]/80">{p.waitingOn}</td>
                  <td className="py-3 font-semibold text-[#7A1F3D]">
                    {p.nextAction}
                  </td>
                  <td className="py-3 text-right">
                    {p.blocked ? (
                      <span className="inline-block rounded-[10px] border border-[#F1E4E7] bg-[#F1E4E7]/50 px-[12px] py-[7px] text-[12px] font-bold text-[#BB8E9B]">
                        Locked
                      </span>
                    ) : (
                      <Link
                        href={p.href}
                        className="inline-block rounded-[10px] bg-[#7A1F3D] px-[14px] py-[8px] text-[13px] font-bold text-[#FDFDFD]"
                      >
                        Open
                      </Link>
                    )}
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
