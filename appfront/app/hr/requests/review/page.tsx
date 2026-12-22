"use client";

import { useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";

type HrDecision = "approve" | "return" | "deny";

export default function HrReviewRequestPage() {
  const { state, recordHrRequestDecision } = useDoxaDemo();
  const req = state.staffingRequest;

  const [decision, setDecision] = useState<HrDecision>("approve");
  const [comment, setComment] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleSend() {
    if ((decision === "return" || decision === "deny") && !comment.trim()) {
      setError("A comment is required to return or deny a request.");
      setStatusMessage(null);
      return;
    }
    setError(null);
    recordHrRequestDecision(decision, comment.trim());
    const label =
      decision === "approve"
        ? "Approved and launched — actionable task created for Inès (Recruiter)"
        : decision === "return"
          ? "Clarification requested (active)"
          : "Denied (no launch task created)";
    setStatusMessage(`Decision recorded: ${label}.`);
  }

  return (
    <DoxaShell defaultRole="hrd">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            HR · Review a request (Samira)
          </h1>
          <span className="rounded-[10px] bg-[#F1E4E7] px-3 py-1 text-[12px] font-bold text-[#7A1F3D]">
            Status: {req.status.replace("_", " ")}
          </span>
        </div>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_360px]">
          <section className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              {req.title} · from Nassim ({req.updatedAt})
            </h2>

            <div className="grid gap-2 text-[13px]">
              <div className="flex gap-2">
                <span className="w-[120px] font-bold text-[#002150]">
                  Reason
                </span>
                <span>{req.reason}</span>
              </div>
              <div className="flex gap-2">
                <span className="w-[120px] font-bold text-[#002150]">
                  Positions
                </span>
                <span>{req.positionsSummary}</span>
              </div>
              <div className="flex gap-2">
                <span className="w-[120px] font-bold text-[#002150]">
                  Needed by
                </span>
                <span className="text-[#7A1F3D]">{req.neededBy}</span>
              </div>
              <div className="flex gap-2">
                <span className="w-[120px] font-bold text-[#002150]">
                  Responsibilities
                </span>
                <span className="text-[#002150]/80">{req.responsibilities}</span>
              </div>
            </div>

            <div className="grid gap-[10px] sm:grid-cols-2">
              <div className="rounded-[14px] border border-dashed border-[#BB8E9B] p-[12px] text-[12px] text-[#002150]">
                <p className="font-bold text-[#7A1F3D]">Needed on day 1</p>
                <p className="mt-1">{req.day1Skills}</p>
              </div>
              <div className="rounded-[14px] border border-dashed border-[#BB8E9B] p-[12px] text-[12px] text-[#002150]">
                <p className="font-bold text-[#7A1F3D]">Can be learned</p>
                <p className="mt-1">{req.learnableSkills}</p>
              </div>
            </div>

            {req.managerReply && (
              <div className="rounded-[12px] border border-[#7A1F3D]/40 bg-[#F1E4E7]/45 p-3 text-[12px] text-[#002150]">
                <p className="font-bold text-[#7A1F3D]">
                  Nassim&apos;s clarification reply:
                </p>
                <p className="mt-1">{req.managerReply}</p>
              </div>
            )}
          </section>

          <aside className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Your decision
            </h2>

            {(
              [
                { id: "approve", label: "Approve and launch" },
                {
                  id: "return",
                  label: "Return for clarification (keeps request active)",
                },
                { id: "deny", label: "Deny" },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-center gap-2 text-[13px]"
              >
                <input
                  type="radio"
                  name="hr-decision"
                  checked={decision === opt.id}
                  onChange={() => setDecision(opt.id)}
                  className="accent-[#7A1F3D]"
                />
                <span
                  className={
                    decision === opt.id ? "font-bold text-[#7A1F3D]" : ""
                  }
                >
                  {opt.label}
                </span>
              </label>
            ))}

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Comment (required to return or deny)
              </label>
              <textarea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Specify what needs clarification or reason for denial..."
                className="w-full rounded-[8px] border border-[#BB8E9B] p-[10px] text-[13px]"
              />
            </div>

            {error && (
              <p className="text-[12px] font-semibold text-[#7A1F3D]">{error}</p>
            )}
            {statusMessage && (
              <p className="text-[12px] font-semibold text-emerald-700">
                {statusMessage}
              </p>
            )}

            <div className="flex gap-[8px] pt-2">
              <Link
                href="/hr/inbox"
                className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#002150]"
              >
                Back
              </Link>
              <button
                type="button"
                onClick={handleSend}
                className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
              >
                Send decision
              </button>
            </div>
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
