"use client";

import { useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";

type Opinion = "Favorable" | "Reserve" | "Unfavorable";

interface ShortlistCandidate {
  id: string;
  name: string;
  score: string;
  recommendation: string;
  summary: string;
}

const CANDIDATES: ShortlistCandidate[] = [
  {
    id: "cand-a",
    name: "Candidate A",
    score: "78/100",
    recommendation: "Recommend",
    summary: "Strong negotiation & bilingual fluency; minor gap on CRM macros.",
  },
  {
    id: "cand-b",
    name: "Candidate B",
    score: "82/100",
    recommendation: "Strongly recommend",
    summary: "Solid technical depth across Oran & remote team delivery.",
  },
  {
    id: "cand-c",
    name: "Candidate C",
    score: "71/100",
    recommendation: "Reserve",
    summary: "Good reasoning score; needs ramp-up on client escalations.",
  },
];

export default function ManagerShortlistPage() {
  const [opinions, setOpinions] = useState<Record<string, Opinion>>({});
  const [comments, setComments] = useState<Record<string, string>>({});

  return (
    <DoxaShell defaultRole="manager">
      <div className="flex flex-col gap-[14px]">
        <div className="flex items-center justify-between">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Manager · Review shortlisted candidates
          </h1>
          <Link
            href="/decision/compare"
            className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD]"
          >
            Compare final opinions
          </Link>
        </div>

        <div className="grid gap-[14px] lg:grid-cols-3">
          {CANDIDATES.map((c) => (
            <article
              key={c.id}
              className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]"
            >
              <h2 className="text-[15px] font-bold text-[#002150]">{c.name}</h2>
              <p className="text-[12px] text-[#7A1F3D]">
                Evaluator score: {c.score}
              </p>
              <p className="text-[12px] text-[#7A1F3D]">
                Evaluator recommendation: {c.recommendation}
              </p>
              <p className="text-[12px] text-[#002150]/80">{c.summary}</p>

              <p className="pt-1 text-[12px] font-bold text-[#002150]">
                Your opinion
              </p>
              <div className="flex flex-wrap gap-3 text-[12px] text-[#002150]">
                {(["Favorable", "Reserve", "Unfavorable"] as Opinion[]).map(
                  (opt) => (
                    <label
                      key={opt}
                      className="flex cursor-pointer items-center gap-1"
                    >
                      <input
                        type="radio"
                        name={`opinion-${c.id}`}
                        checked={opinions[c.id] === opt}
                        onChange={() =>
                          setOpinions((prev) => ({ ...prev, [c.id]: opt }))
                        }
                        className="accent-[#7A1F3D]"
                      />
                      {opt}
                    </label>
                  )
                )}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                  Comment
                </label>
                <textarea
                  rows={2}
                  value={comments[c.id] ?? ""}
                  onChange={(e) =>
                    setComments((prev) => ({ ...prev, [c.id]: e.target.value }))
                  }
                  placeholder="Explain your assessment..."
                  className="w-full rounded-[8px] border border-[#BB8E9B] p-2 text-[13px] text-[#002150]"
                />
              </div>

              <Link
                href="/decision/compare"
                className="mt-auto w-fit rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]"
              >
                Open full file
              </Link>
            </article>
          ))}
        </div>

        <p className="text-[12px] font-bold text-[#7A1F3D]">
          Your opinion is one of two approvals. HR also decides. The process
          ends only when HR records the decision.
        </p>
      </div>
    </DoxaShell>
  );
}
