"use client";

import { useEffect, useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi, type ApiApplication } from "@/lib/api/doxa-api";

interface CampaignApplication {
  id: string;
  candidate: string;
  pdfCode: string;
  version: "V1" | "V2";
  status: "Pending" | "Shortlisted" | "Rejected" | "Incomplete";
  summary: string;
  hasPdf: boolean;
}

const APPLICATIONS: CampaignApplication[] = [
  {
    id: "app-0047",
    candidate: "Sarah A.",
    pdfCode: "CV-0047.pdf",
    version: "V1",
    status: "Shortlisted",
    summary: "Telecom data work + e-banking hackathon (Power BI separate).",
    hasPdf: true,
  },
  {
    id: "app-0162",
    candidate: "Mehdi B.",
    pdfCode: "CV-0162.pdf",
    version: "V1",
    status: "Pending",
    summary: "French CV: banking transaction scripts + employee attrition.",
    hasPdf: true,
  },
  {
    id: "app-0311",
    candidate: "Amel K.",
    pdfCode: "CV-0311.pdf",
    version: "V2",
    status: "Pending",
    summary: "Analysis of banking indicators + listed Power BI skill.",
    hasPdf: true,
  },
  {
    id: "app-0399",
    candidate: "Rami T.",
    pdfCode: "Missing attachment",
    version: "V2",
    status: "Incomplete",
    summary: "Diploma attachment failed extraction — flagged explicitly.",
    hasPdf: false,
  },
];

export default function RecruiterApplicationsPage() {
  const { state } = useDoxaDemo();
  const isLive = Boolean(state.session?.accessToken);

  const [liveApps, setLiveApps] = useState<CampaignApplication[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [versionFilter, setVersionFilter] = useState<"ALL" | "V1" | "V2">("ALL");
  const [selectedId, setSelectedId] = useState(APPLICATIONS[0].id);
  const [opinionQuestion, setOpinionQuestion] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function mapApiApplication(app: ApiApplication): CampaignApplication {
    const version = app.job_post_version >= 2 ? "V2" : "V1";
    const statusMap: Record<
      ApiApplication["review_status"],
      CampaignApplication["status"]
    > = {
      not_reviewed: "Pending",
      reviewed: "Pending",
      pending_manager: "Pending",
      advanced: "Shortlisted",
      rejected: "Rejected",
    };
    return {
      id: app.id,
      candidate: `Candidate ${app.candidate_id.slice(0, 8)}`,
      pdfCode: app.resume_url ? app.resume_url.split("/").pop() || app.resume_url : "Missing attachment",
      version,
      status: statusMap[app.review_status],
      summary: `Submitted ${new Date(app.submitted_at).toLocaleDateString()} · Review: ${app.review_status.replace(/_/g, " ")}`,
      hasPdf: Boolean(app.resume_url),
    };
  }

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
        const mapped = rows.map(mapApiApplication);
        setLiveApps(mapped);
        if (mapped.length > 0) setSelectedId(mapped[0].id);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load applications."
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

  const sourceApps = isLive ? (liveApps ?? []) : APPLICATIONS;

  const filtered = sourceApps.filter((a) => {
    const matchesSearch =
      !search.trim() ||
      a.candidate.toLowerCase().includes(search.toLowerCase()) ||
      a.pdfCode.toLowerCase().includes(search.toLowerCase());
    const matchesVersion =
      versionFilter === "ALL" || a.version === versionFilter;
    return matchesSearch && matchesVersion;
  });

  const active =
    filtered.find((a) => a.id === selectedId) ?? filtered[0] ?? null;

  return (
    <DoxaShell defaultRole="recruiter">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Recruiter · Applications & private PDFs
          </h1>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search candidate or CV ID..."
              className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 py-2 text-[13px] outline-none focus:border-[#7A1F3D]"
            />
            <select
              aria-label="Filter by profile version"
              value={versionFilter}
              onChange={(e) =>
                setVersionFilter(e.target.value as "ALL" | "V1" | "V2")
              }
              className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 py-2 text-[13px] font-bold text-[#002150]"
            >
              <option value="ALL">All versions</option>
              <option value="V1">Profile V1</option>
              <option value="V2">Profile V2</option>
            </select>
          </div>
        </div>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_380px]">
          <section className="overflow-x-auto rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            {error && (
              <p className="mb-2 text-[12px] font-semibold text-[#7A1F3D]">
                {error}
              </p>
            )}
            {isLive && loading ? (
              <p className="py-6 text-center text-[12px] text-[#BB8E9B]">
                Loading applications...
              </p>
            ) : filtered.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[#BB8E9B]">
                No applications match the current filter.
              </p>
            ) : (
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#F1E4E7] text-[12px] font-bold text-[#7A1F3D]">
                  <th className="py-2">Candidate</th>
                  <th className="py-2">CV</th>
                  <th className="py-2">Version</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((app) => (
                  <tr
                    key={app.id}
                    onClick={() => {
                      setSelectedId(app.id);
                      setNotice(null);
                    }}
                    className={`cursor-pointer border-b border-[#F1E4E7]/60 transition ${
                      active?.id === app.id
                        ? "bg-[#F1E4E7]/60"
                        : "hover:bg-[#F1E4E7]/25"
                    }`}
                  >
                    <td className="py-3 font-bold text-[#002150]">
                      {app.candidate}
                    </td>
                    <td className="py-3 text-[#002150]">{app.pdfCode}</td>
                    <td className="py-3">
                      <span className="rounded-[8px] bg-[#F1E4E7] px-2 py-0.5 text-[11px] font-bold text-[#7A1F3D]">
                        {app.version}
                      </span>
                    </td>
                    <td className="py-3 text-[12px] font-semibold text-[#7A1F3D]">
                      {app.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            )}
          </section>

          <aside className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            {!active ? (
              <p className="text-[12px] text-[#BB8E9B]">
                Select an application to inspect details.
              </p>
            ) : (
              <>
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-[#002150]">
                {active.candidate} · {active.pdfCode}
              </h2>
              <span className="rounded-[8px] bg-[#F1E4E7] px-2 py-0.5 text-[11px] font-bold text-[#7A1F3D]">
                {active.version}
              </span>
            </div>

            {active.hasPdf ? (
              <div className="rounded-[12px] border border-[#F1E4E7] bg-[#F1E4E7]/30 p-3 text-[12px] text-[#002150]">
                <p className="font-bold text-[#7A1F3D]">
                  Private PDF preview (authorized session)
                </p>
                <p className="mt-1">{active.summary}</p>
              </div>
            ) : (
              <div className="rounded-[12px] border border-dashed border-[#7A1F3D] bg-[#F1E4E7]/40 p-3 text-[12px] font-semibold text-[#7A1F3D]">
                {active.summary}
              </div>
            )}

            <div className="border-t border-[#F1E4E7] pt-3">
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Ask Hiring Manager for a second opinion (this CV only)
              </label>
              <textarea
                rows={2}
                value={opinionQuestion}
                onChange={(e) => setOpinionQuestion(e.target.value)}
                placeholder="e.g. Does this banking hackathon count toward day-1 readiness?"
                className="w-full rounded-[8px] border border-[#BB8E9B] p-2 text-[12px]"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  if (!opinionQuestion.trim()) {
                    setNotice("Enter a specific question before forwarding.");
                    return;
                  }
                  const token = state.session?.accessToken;
                  if (token && active) {
                    setSubmitting(true);
                    try {
                      const updated = await doxaApi.reviewApplication(
                        token,
                        active.id,
                        { status: "pending_manager" }
                      );
                      setLiveApps((prev) =>
                        prev
                          ? prev.map((item) =>
                              item.id === updated.id
                                ? mapApiApplication(updated)
                                : item
                            )
                          : prev
                      );
                      setNotice(
                        `Forwarded ${active.candidate} (${active.pdfCode}) to Hiring Manager via backend.`
                      );
                      setOpinionQuestion("");
                    } catch (err) {
                      setNotice(
                        err instanceof Error
                          ? err.message
                          : "Failed to forward application."
                      );
                    } finally {
                      setSubmitting(false);
                    }
                    return;
                  }
                  setNotice(
                    `Forwarded ${active.candidate} (${active.pdfCode}) to Hiring Manager without exposing unrelated CVs.`
                  );
                  setOpinionQuestion("");
                }}
                className="mt-2 w-full cursor-pointer rounded-[10px] bg-[#7A1F3D] px-3 py-2 text-[12px] font-bold text-[#FDFDFD] disabled:opacity-60"
              >
                {submitting ? "Forwarding..." : "Request manager opinion"}
              </button>
              {notice && (
                <p className="mt-2 text-[12px] font-semibold text-[#7A1F3D]">
                  {notice}
                </p>
              )}
            </div>
              </>
            )}
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
