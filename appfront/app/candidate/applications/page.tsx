"use client";

import { useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";

const SARAH_APPLICATIONS = [
  {
    id: "sarah-mkt",
    role: "Digital Marketing Specialist",
    location: "Oran Technopole",
    currentStep: 3,
    documents: [
      "Sarah_CV_DigitalMarketing.pdf",
      "CoverLetter_Marketing.pdf",
    ],
    timeline: [
      "Application received",
      "Shortlisted for interview",
      "Interview proposed · Thu 10:00 AM",
      "Final outcome",
    ],
    nextAction: "Confirm Thursday 10:00 AM interview",
    href: "/candidate/interview",
  },
  {
    id: "sarah-comms",
    role: "Corporate Communications Officer",
    location: "Algiers HQ",
    currentStep: 2,
    documents: [
      "Sarah_CV_Communications.pdf",
      "CoverLetter_Communications.pdf",
    ],
    timeline: [
      "Application received",
      "Under screening review",
      "Interview scheduling",
      "Final outcome",
    ],
    nextAction: "View status (no action needed)",
    href: "/candidate/interview",
  },
];

export default function CandidateApplicationsPage() {
  const [selectedId, setSelectedId] = useState(SARAH_APPLICATIONS[0].id);
  const active =
    SARAH_APPLICATIONS.find((a) => a.id === selectedId) ??
    SARAH_APPLICATIONS[0];

  return (
    <DoxaShell defaultRole="candidate">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          Candidate · My applications (Sarah)
        </h1>

        <div className="flex flex-wrap gap-2">
          {SARAH_APPLICATIONS.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => setSelectedId(app.id)}
              className={`cursor-pointer rounded-[10px] px-4 py-2 text-[13px] font-bold transition ${
                active.id === app.id
                  ? "bg-[#7A1F3D] text-[#FDFDFD]"
                  : "border border-[#BB8E9B] bg-[#FDFDFD] text-[#002150]"
              }`}
            >
              {app.role} ({app.location})
            </button>
          ))}
        </div>

        <section className="flex flex-col gap-[14px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[18px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-bold text-[#002150]">
                {active.role}
              </h2>
              <p className="text-[12px] text-[#7A1F3D]">{active.location}</p>
            </div>
            <Link
              href={active.href}
              className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD]"
            >
              {active.nextAction}
            </Link>
          </div>

          <div className="grid gap-2 md:grid-cols-4">
            {active.timeline.map((step, idx) => {
              const done = idx + 1 <= active.currentStep;
              return (
                <div
                  key={step}
                  className={`rounded-[12px] border p-3 text-[12px] ${
                    done
                      ? "border-[#7A1F3D] bg-[#F1E4E7]/50 font-bold text-[#7A1F3D]"
                      : "border-[#F1E4E7] bg-[#FDFDFD] text-[#BB8E9B]"
                  }`}
                >
                  {idx + 1}. {step}
                </div>
              );
            })}
          </div>

          <div>
            <h3 className="text-[13px] font-bold text-[#002150]">
              Documents submitted for this opening
            </h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {active.documents.map((doc) => (
                <span
                  key={doc}
                  className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 py-1.5 text-[12px] font-semibold text-[#002150]"
                >
                  {doc}
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>
    </DoxaShell>
  );
}
