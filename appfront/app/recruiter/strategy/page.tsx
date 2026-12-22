"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi } from "@/lib/api/doxa-api";

interface ChannelCard {
  id: string;
  name: string;
  enabled: boolean;
  reach: string;
  rationale: string;
}

const INITIAL_CHANNELS: ChannelCard[] = [
  {
    id: "ch1",
    name: "Internal posting",
    enabled: true,
    reach: "Reach: 300 employees",
    rationale: "Fast internal mobility and zero external cost.",
  },
  {
    id: "ch2",
    name: "Job boards",
    enabled: true,
    reach: "Reach: wide · standard budget",
    rationale: "Broad regional visibility across Oran and Tlemcen.",
  },
  {
    id: "ch3",
    name: "Professional networks",
    enabled: false,
    reach: "Reach: targeted",
    rationale: "",
  },
  {
    id: "ch4",
    name: "Specialized firm",
    enabled: false,
    reach: "Reach: executive / niche",
    rationale: "",
  },
];

export default function RecruiterStrategyPage() {
  const { state } = useDoxaDemo();
  const isLive = Boolean(state.session?.accessToken);

  const [jobPostId, setJobPostId] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("jobPostId") ?? "";
  });
  const [channels, setChannels] = useState<ChannelCard[]>(INITIAL_CHANNELS);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmitStrategy() {
    const token = state.session?.accessToken;
    if (token && jobPostId.trim()) {
      setSaving(true);
      setError(null);
      try {
        const methods = channels
          .filter((c) => c.enabled)
          .map((c) => ({
            type: c.name,
            description: c.rationale || c.reach,
          }));
        await doxaApi.updateSearchMethods(token, jobPostId.trim(), methods);
        setSubmitted(true);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to submit strategy."
        );
      } finally {
        setSaving(false);
      }
      return;
    }
    setSubmitted(true);
  }

  return (
    <DoxaShell defaultRole="recruiter">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-bold text-[#7A1F3D]">
              Recruiter · Search strategy (Manual)
            </h1>
            <p className="text-[12px] text-[#BB8E9B]">
              Select channels and document rationale manually. No AI channel
              suggestions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isLive && (
              <input
                type="text"
                value={jobPostId}
                onChange={(e) => setJobPostId(e.target.value)}
                placeholder="Job Post UUID..."
                className="h-[38px] rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 text-[12px]"
              />
            )}
            <button
              type="button"
              disabled={saving}
              onClick={handleSubmitStrategy}
              className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] disabled:opacity-60"
            >
              {saving ? "Submitting..." : "Submit strategy to HR"}
            </button>
          </div>
        </div>

        {error && (
          <p className="text-[12px] font-semibold text-[#7A1F3D]">{error}</p>
        )}

        {submitted && (
          <p className="rounded-[12px] border border-[#BB8E9B] bg-[#F1E4E7]/60 px-4 py-2 text-[12px] font-bold text-[#7A1F3D]">
            Strategy submitted to HR Director for approval.
          </p>
        )}

        <div className="grid gap-[12px] md:grid-cols-2 lg:grid-cols-4">
          {channels.map((ch) => (
            <div
              key={ch.id}
              className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-bold text-[#002150]">
                  {ch.name}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setChannels((prev) =>
                      prev.map((item) =>
                        item.id === ch.id
                          ? { ...item, enabled: !item.enabled }
                          : item
                      )
                    )
                  }
                  className={`cursor-pointer rounded-[14px] border px-[10px] py-[3px] text-[11px] font-bold ${
                    ch.enabled
                      ? "border-[#7A1F3D] bg-[#F1E4E7] text-[#7A1F3D]"
                      : "border-[#F1E4E7] bg-[#FDFDFD] text-[#BB8E9B]"
                  }`}
                >
                  {ch.enabled ? "ON" : "OFF"}
                </button>
              </div>
              <p className="text-[12px] text-[#7A1F3D]">{ch.reach}</p>
              <label className="text-[12px] font-bold text-[#002150]">
                Why this channel
              </label>
              <textarea
                rows={3}
                value={ch.rationale}
                onChange={(e) =>
                  setChannels((prev) =>
                    prev.map((item) =>
                      item.id === ch.id
                        ? { ...item, rationale: e.target.value }
                        : item
                    )
                  )
                }
                placeholder="Explain channel choice..."
                className="w-full rounded-[8px] border border-[#BB8E9B] p-2 text-[12px]"
              />
            </div>
          ))}
        </div>

        <p className="text-[12px] font-bold text-[#7A1F3D]">
          HR approves both the profile and search strategy before launch.
        </p>
      </div>
    </DoxaShell>
  );
}
