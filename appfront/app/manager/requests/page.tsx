"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi } from "@/lib/api/doxa-api";

const PIPELINE_STEPS = [
  "Need expressed · 10/12",
  "HR review",
  "Profile",
  "Search strategy",
  "Applications",
  "Screening",
  "Evaluation",
  "Summary",
  "Final decision (HR AND you must approve)",
];

export default function ManagerRequestsPage() {
  const { state, syncManagerRequests, submitManagerClarification } =
    useDoxaDemo();
  const req = state.staffingRequest;
  const isLive = Boolean(state.session?.accessToken);

  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [reply, setReply] = useState(
    req.managerReply ||
      "Yes, CRM tools can be learned in ~3 weeks. Oran Technopole Building B."
  );
  const [learnable, setLearnable] = useState(req.learnableSkills);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!state.session?.accessToken) return;
    let active = true;
    const run = async () => {
      setLoading(true);
      setApiError(null);
      try {
        await syncManagerRequests();
      } catch (err) {
        if (active) {
          setApiError(
            err instanceof Error ? err.message : "Failed to load requests."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.session?.accessToken]);

  const badgeLabel =
    req.status === "clarification_requested"
      ? "CLARIFICATION REQUESTED · STILL OPEN"
      : req.status === "resubmitted"
        ? "RESUBMITTED TO HR · PENDING REVIEW"
        : req.status === "approved"
          ? "APPROVED · SENT TO RECRUITER"
          : "CLOSED · DENIED BY HR";

  const currentStep = req.status === "approved" ? 3 : 2;

  async function handleResubmit() {
    if (!reply.trim()) return;
    setSubmitting(true);
    setApiError(null);
    try {
      await submitManagerClarification(reply.trim(), learnable.trim());
      setSubmittedNotice(
        "Clarification sent and resubmitted to Samira (HR Director)."
      );
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : "Failed to resubmit request."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLiveResubmit(
    liveId: string,
    jobTitle: string,
    jobResponsibility: string,
    requiredSkills: string[],
    numberOfPositions: number
  ) {
    if (!state.session?.accessToken || !reply.trim()) return;
    setSubmitting(true);
    setApiError(null);
    try {
      await doxaApi.updateManagerRequest(state.session.accessToken, liveId, {
        job_title: jobTitle,
        job_responsibility: jobResponsibility,
        required_skills: [...requiredSkills, `Learnable: ${learnable.trim()}`],
        number_of_positions: numberOfPositions,
        additional_info: reply.trim(),
      });
      await syncManagerRequests();
      setSubmittedNotice("Clarification resubmitted to backend.");
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : "Failed to resubmit request."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DoxaShell defaultRole="manager">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Manager · Request tracker (Nassim)
          </h1>
          <Link
            href="/manager/requests/new"
            className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
          >
            + New staffing request
          </Link>
        </div>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_430px]">
          <section className="flex flex-col gap-[12px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Active & recent requests
            </h2>

            {apiError && (
              <p className="rounded-[10px] border border-[#7A1F3D]/40 bg-[#F1E4E7]/50 px-3 py-2 text-[12px] font-semibold text-[#7A1F3D]">
                {apiError}
              </p>
            )}

            {isLive && loading && (
              <p className="text-[12px] text-[#BB8E9B]">
                Loading requests from backend...
              </p>
            )}

            {isLive && !loading && state.liveRequests.length === 0 && (
              <p className="rounded-[12px] border border-dashed border-[#BB8E9B] p-4 text-[12px] text-[#002150]/75">
                No manager requests found in backend yet. Create one with &ldquo;+ New staffing request&rdquo;.
              </p>
            )}

            {isLive &&
              state.liveRequests.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-[8px] rounded-[14px] border-2 border-[#7A1F3D] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_12px_0px_rgba(0,33,80,0.06)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14px] font-bold text-[#002150]">
                      {item.job_title} ({item.number_of_positions})
                    </p>
                    <span className="text-[11px] font-semibold text-[#BB8E9B]">
                      Updated {new Date(item.updated_at).toLocaleDateString()}
                    </span>
                  </div>
                  <span className="w-fit rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7] px-[10px] py-[3px] text-[11px] font-bold uppercase text-[#7A1F3D]">
                    {item.status.replace(/_/g, " ")}
                  </span>
                  <p className="text-[12px] text-[#002150]/80">
                    {item.job_responsibility}
                  </p>
                  {item.returned_reason && (
                    <div className="flex flex-col gap-2 rounded-[12px] border border-dashed border-[#BB8E9B] bg-[#F1E4E7]/40 p-3">
                      <p className="text-[12px] font-bold text-[#7A1F3D]">
                        HR Question: {item.returned_reason}
                      </p>
                      <textarea
                        rows={2}
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                        className="rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] p-2 text-[12px]"
                      />
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          handleLiveResubmit(
                            item.id,
                            item.job_title,
                            item.job_responsibility,
                            item.required_skills,
                            item.number_of_positions
                          )
                        }
                        className="w-fit cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[8px] text-[13px] font-bold text-[#FDFDFD] disabled:opacity-60"
                      >
                        {submitting ? "Sending..." : "Reply & resubmit to HR"}
                      </button>
                    </div>
                  )}
                </div>
              ))}

            {!isLive && (
              <>
            <div className="flex flex-col gap-[10px] rounded-[14px] border-2 border-[#7A1F3D] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_12px_0px_rgba(0,33,80,0.06)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[14px] font-bold text-[#002150]">
                  {req.title} · {req.positionsSummary}
                </p>
                <span className="text-[11px] font-semibold text-[#BB8E9B]">
                  Updated {req.updatedAt}
                </span>
              </div>
              <span className="w-fit rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7] px-[10px] py-[3px] text-[11px] font-bold text-[#7A1F3D]">
                {badgeLabel}
              </span>

              {req.status === "clarification_requested" && (
                <div className="flex flex-col gap-2 rounded-[12px] border border-dashed border-[#BB8E9B] bg-[#F1E4E7]/40 p-3">
                  <p className="text-[12px] font-bold text-[#7A1F3D]">
                    HR Question: {req.hrQuestion}
                  </p>
                  <label className="text-[11px] font-bold text-[#002150]">
                    Learnable / trainable skills
                  </label>
                  <input
                    type="text"
                    value={learnable}
                    onChange={(e) => setLearnable(e.target.value)}
                    className="h-[34px] rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2.5 text-[12px]"
                  />
                  <label className="text-[11px] font-bold text-[#002150]">
                    Your reply to HR
                  </label>
                  <textarea
                    rows={2}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    className="rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] p-2 text-[12px]"
                  />
                  <button
                    type="button"
                    onClick={handleResubmit}
                    className="w-fit cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[8px] text-[13px] font-bold text-[#FDFDFD]"
                  >
                    Reply & resubmit to HR
                  </button>
                </div>
              )}

              {submittedNotice && (
                <p className="text-[12px] font-semibold text-emerald-700">
                  {submittedNotice}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-[6px] rounded-[14px] border border-[#F1E4E7] p-[12px]">
              <p className="text-[13px] font-bold text-[#002150]">
                Data Analyst (1)
              </p>
              <span className="w-fit rounded-[14px] bg-[#F1E4E7]/60 px-[8px] py-[3px] text-[11px] font-bold text-[#7A1F3D]">
                Step 6 · Screening (V1)
              </span>
            </div>

            <div className="flex flex-col gap-[6px] rounded-[14px] border border-[#F1E4E7] p-[12px]">
              <p className="text-[13px] font-bold text-[#002150]">
                Designer (1)
              </p>
              <span className="w-fit rounded-[14px] bg-[#F1E4E7]/60 px-[8px] py-[3px] text-[11px] font-bold text-[#7A1F3D]">
                CLOSED · Denied by HR
              </span>
              <p className="text-[12px] text-[#002150]/80">
                Reason: Q1 headcount freeze across design roles.
              </p>
            </div>
              </>
            )}
          </section>

          <aside className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Where is my request?
            </h2>
            <p className="text-[12px] font-bold text-[#7A1F3D]">
              {req.title} · {req.positionsSummary}
            </p>

            <div className="flex flex-col gap-[6px]">
              {PIPELINE_STEPS.map((label, idx) => {
                const stepNum = idx + 1;
                const done = stepNum < currentStep;
                const active = stepNum === currentStep;
                const marker = done ? "✓" : active ? "●" : "○";
                return (
                  <p
                    key={label}
                    className={`text-[13px] ${
                      active
                        ? "font-bold text-[#7A1F3D]"
                        : done
                          ? "font-semibold text-[#002150]"
                          : "text-[#BB8E9B]"
                    }`}
                  >
                    {marker} {stepNum} &nbsp;{label}
                  </p>
                );
              })}
            </div>

            <div className="mt-2 flex flex-col gap-[6px] rounded-[14px] border border-dashed border-[#BB8E9B] bg-[#F1E4E7]/40 p-[12px] text-[12px] text-[#002150]">
              <p>HR question: {req.hrQuestion}</p>
              {req.managerReply && (
                <p className="font-semibold">Your reply: {req.managerReply}</p>
              )}
              <p className="font-bold text-[#7A1F3D]">
                Responsible now:{" "}
                {req.status === "clarification_requested"
                  ? "Nassim (Hiring Manager)"
                  : req.status === "resubmitted"
                    ? "Samira B. (HR Director)"
                    : req.status === "approved"
                      ? "Inès (Internal Recruiter)"
                      : "Closed"}
              </p>
            </div>
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
