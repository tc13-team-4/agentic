"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi } from "@/lib/api/doxa-api";

export default function HrStrategyPage() {
  const { state } = useDoxaDemo();
  const isLive = Boolean(state.session?.accessToken);

  const [jobPostId, setJobPostId] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("jobPostId") ?? "";
  });
  const [channels, setChannels] = useState({
    internal: true,
    boards: true,
    networks: false,
    firm: true,
  });
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleAction(action: "approve" | "reject") {
    const token = state.session?.accessToken;
    if (token && jobPostId.trim()) {
      setSaving(true);
      setError(null);
      try {
        if (action === "approve") {
          await doxaApi.approveSearchMethods(token, jobPostId.trim());
          setStatus("Job description v1 and search strategy approved & locked.");
        } else {
          await doxaApi.rejectSearchMethods(token, jobPostId.trim());
          setStatus("Search strategy rejected and returned to recruiter.");
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to update strategy."
        );
      } finally {
        setSaving(false);
      }
      return;
    }
    setStatus(
      action === "approve"
        ? "Job description v1 and search strategy approved & locked."
        : "Returned to recruiter with HR comment."
    );
  }

  return (
    <DoxaShell defaultRole="hrd">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            HR · Approve profile and search strategy
          </h1>
          {isLive && (
            <input
              type="text"
              value={jobPostId}
              onChange={(e) => setJobPostId(e.target.value)}
              placeholder="Job Post UUID..."
              className="h-[36px] rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 text-[12px]"
            />
          )}
        </div>

        <div className="grid gap-[14px] lg:grid-cols-2">
          <section className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Job posting v1 (draft by Inès)
            </h2>
            {[
              "Title · Backend Developer",
              "Responsibilities · Build and scale REST APIs and data pipelines",
              "Location · Oran & Tlemcen",
              "Qualifications · Day 1: TypeScript, SQL · Learnable: Docker",
              "Terms of employment · Full-time permanent",
            ].map((row) => (
              <div
                key={row}
                className="rounded-[12px] border border-[#F1E4E7] p-[10px] text-[12px] text-[#002150]"
              >
                {row}
              </div>
            ))}
          </section>

          <section className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Search strategy proposed
            </h2>

            {[
              {
                key: "internal" as const,
                label: "Internal posting",
                note: "Recruiter rationale: fast, low cost",
              },
              {
                key: "boards" as const,
                label: "Job boards",
                note: "Recruiter rationale: wide regional reach",
              },
              {
                key: "networks" as const,
                label: "Professional networks",
                note: "Recruiter rationale: direct outreach",
              },
              {
                key: "firm" as const,
                label: "Specialized firm",
                note: "Recruiter rationale: hard-to-find profile",
              },
            ].map((ch) => (
              <label
                key={ch.key}
                className="flex cursor-pointer flex-col gap-0.5 rounded-[12px] border border-[#F1E4E7] p-[10px]"
              >
                <span className="flex items-center gap-2 text-[13px] font-bold text-[#002150]">
                  <input
                    type="checkbox"
                    checked={channels[ch.key]}
                    onChange={() =>
                      setChannels((prev) => ({
                        ...prev,
                        [ch.key]: !prev[ch.key],
                      }))
                    }
                    className="accent-[#7A1F3D]"
                  />
                  {ch.label}
                </span>
                <span className="pl-6 text-[12px] text-[#7A1F3D]">
                  {ch.note}
                </span>
              </label>
            ))}

            <p className="text-[12px] font-bold text-[#BB8E9B]">
              Approving locks the job description as v1. Later edits require
              re-approval.
            </p>

            {error && (
              <p className="text-[12px] font-semibold text-[#7A1F3D]">{error}</p>
            )}
            {status && (
              <p className="text-[12px] font-semibold text-emerald-700">
                {status}
              </p>
            )}

            <div className="flex flex-wrap gap-[8px]">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleAction("reject")}
                className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D] disabled:opacity-60"
              >
                Return with comment
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleAction("approve")}
                className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] disabled:opacity-60"
              >
                {saving ? "Saving..." : "Approve both"}
              </button>
            </div>
          </section>
        </div>
      </div>
    </DoxaShell>
  );
}
