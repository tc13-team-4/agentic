"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi } from "@/lib/api/doxa-api";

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
  const { state } = useDoxaDemo();
  const isLive = Boolean(state.session?.accessToken);

  const [liveCandidates, setLiveCandidates] = useState<ShortlistCandidate[] | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opinions, setOpinions] = useState<Record<string, Opinion>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const token = state.session?.accessToken;
    if (!token) return;
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const rows = await doxaApi.listApplications(token);
        if (!active) return;
        const filtered = rows.filter(
          (a) =>
            a.review_status === "pending_manager" ||
            a.review_status === "advanced"
        );
        setLiveCandidates(
          filtered.map((a) => ({
            id: a.id,
            name: `Candidate ${a.candidate_id.slice(0, 8)}`,
            score: a.review_status === "advanced" ? "Advanced" : "Pending manager",
            recommendation: a.review_status.replace(/_/g, " "),
            summary: `Application ${a.id.slice(0, 8)} · Submitted ${new Date(a.submitted_at).toLocaleDateString()}`,
          }))
        );
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load shortlist."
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
  }, [state.session?.accessToken]);

  async function handleManagerDecision(id: string, status: "advanced" | "rejected") {
    const token = state.session?.accessToken;
    if (!token) return;
    setSavingId(id);
    setError(null);
    try {
      await doxaApi.managerDecisionOnApplication(token, id, { status });
      setNotice(`Recorded manager decision (${status}) for ${id.slice(0, 8)}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to record decision."
      );
    } finally {
      setSavingId(null);
    }
  }

  const cards = isLive ? (liveCandidates ?? []) : CANDIDATES;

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

        {error && (
          <p className="text-[12px] font-semibold text-[#7A1F3D]">{error}</p>
        )}
        {notice && (
          <p className="text-[12px] font-semibold text-emerald-700">{notice}</p>
        )}
        {isLive && loading ? (
          <p className="text-[12px] text-[#BB8E9B]">
            Loading shortlisted candidates...
          </p>
        ) : cards.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-[#BB8E9B] p-4 text-[12px] text-[#002150]/75">
            No applications pending manager decision.
          </p>
        ) : (
        <div className="grid gap-[14px] lg:grid-cols-3">
          {cards.map((c) => (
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

              <div className="mt-auto flex flex-wrap gap-2">
                {isLive && (
                  <>
                    <button
                      type="button"
                      disabled={savingId === c.id}
                      onClick={() => handleManagerDecision(c.id, "advanced")}
                      className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-3 py-2 text-[12px] font-bold text-[#FDFDFD] disabled:opacity-60"
                    >
                      Advance
                    </button>
                    <button
                      type="button"
                      disabled={savingId === c.id}
                      onClick={() => handleManagerDecision(c.id, "rejected")}
                      className="cursor-pointer rounded-[10px] border border-[#7A1F3D] px-3 py-2 text-[12px] font-bold text-[#7A1F3D] disabled:opacity-60"
                    >
                      Reject
                    </button>
                  </>
                )}
                <Link
                  href={
                    isLive
                      ? `/decision/compare?applicationId=${c.id}`
                      : "/decision/compare"
                  }
                  className="w-fit rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]"
                >
                  Open full file
                </Link>
              </div>
            </article>
          ))}
        </div>
        )}

        <p className="text-[12px] font-bold text-[#7A1F3D]">
          Your opinion is one of two approvals. HR also decides. The process
          ends only when HR records the decision.
        </p>
      </div>
    </DoxaShell>
  );
}
