"use client";

import { useEffect, useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi, type ApiManagerRequest } from "@/lib/api/doxa-api";

export default function RecruiterPostingPage() {
  const { state } = useDoxaDemo();
  const isLive = Boolean(state.session?.accessToken);

  const [approvedRequests, setApprovedRequests] = useState<ApiManagerRequest[]>([]);
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [createdJobPostId, setCreatedJobPostId] = useState<string | null>(null);
  const [title, setTitle] = useState("Backend Developer");
  const [responsibilities, setResponsibilities] = useState(
    "Design REST APIs, maintain PostgreSQL schemas, and collaborate with QA."
  );
  const [location, setLocation] = useState("Oran ×2, Tlemcen ×1");
  const [qualifications, setQualifications] = useState(
    "Day 1: TypeScript, SQL · Learnable: Docker"
  );
  const [terms, setTerms] = useState("Full-time CDI · Competitive salary");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const token = state.session?.accessToken;
    if (!token) return;
    doxaApi
      .listManagerRequests(token)
      .then((rows) => {
        const approved = rows.filter((r) => r.status === "approved");
        setApprovedRequests(approved);
        if (approved.length > 0) {
          setSelectedRequestId(approved[0].id);
          setTitle(approved[0].job_title);
          setResponsibilities(approved[0].job_responsibility);
          setQualifications(approved[0].required_skills.join(", "));
        }
      })
      .catch(() => {
        // Keep form editable even if listing fails
      });
  }, [state.session?.accessToken]);

  async function handlePublishOrSave() {
    const token = state.session?.accessToken;
    if (!token) {
      setStatus("Sent to HR Director for approval.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (!createdJobPostId) {
        if (!selectedRequestId) {
          setError("Select an approved manager request first.");
          return;
        }
        const post = await doxaApi.createJobPost(token, {
          manager_request_id: selectedRequestId,
          location,
          terms_of_employment: terms || null,
        });
        setCreatedJobPostId(post.id);
        setStatus(`Created job post (${post.id.slice(0, 8)}) in backend.`);
      } else {
        const updated = await doxaApi.updateJobPost(token, createdJobPostId, {
          title,
          description: responsibilities,
          location,
          qualifications,
          terms_of_employment: terms || null,
        });
        setStatus(`Updated job post (${updated.id.slice(0, 8)}) in backend.`);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save job posting."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <DoxaShell defaultRole="recruiter">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Recruiter · Job posting editor (Manual)
          </h1>
          <span className="rounded-[10px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-3 py-1 text-[11px] font-bold text-[#7A1F3D]">
            Human-authored · No AI rewriting
          </span>
        </div>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_340px]">
          <section className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">Posting</h2>

            {isLive && (
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                  Approved manager request
                </label>
                <select
                  value={selectedRequestId}
                  onChange={(e) => setSelectedRequestId(e.target.value)}
                  className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-[10px] text-[13px]"
                >
                  {approvedRequests.length === 0 ? (
                    <option value="">No approved requests found</option>
                  ) : (
                    approvedRequests.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.job_title} ({r.number_of_positions})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Job title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] px-[10px] text-[13px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Responsibilities
              </label>
              <textarea
                rows={2}
                value={responsibilities}
                onChange={(e) => setResponsibilities(e.target.value)}
                className="w-full rounded-[8px] border border-[#BB8E9B] p-[10px] text-[13px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Work location
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] px-[10px] text-[13px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Qualifications
              </label>
              <textarea
                rows={2}
                value={qualifications}
                onChange={(e) => setQualifications(e.target.value)}
                className="w-full rounded-[8px] border border-[#BB8E9B] p-[10px] text-[13px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                Terms of employment
              </label>
              <input
                type="text"
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] px-[10px] text-[13px]"
              />
            </div>
          </section>

          <aside className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Clarity checklist
            </h2>
            <p className="text-[12px] text-[#002150]">✓ Title</p>
            <p className="text-[12px] text-[#002150]">✓ Responsibilities</p>
            <p className="text-[12px] text-[#002150]">✓ Location</p>
            <p className="text-[12px] text-[#002150]">
              ✓ Qualifications: Day 1 vs Learnable separated
            </p>
            <p className="text-[12px] text-[#002150]">✓ Terms of employment</p>

            {error && (
              <p className="mt-2 text-[12px] font-semibold text-[#7A1F3D]">
                {error}
              </p>
            )}
            {status && (
              <p className="mt-2 text-[12px] font-semibold text-emerald-700">
                {status}
              </p>
            )}

            <div className="mt-auto flex gap-[8px] pt-4">
              <button
                type="button"
                onClick={() => setStatus("Posting draft saved locally.")}
                className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]"
              >
                Save draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handlePublishOrSave}
                className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] disabled:opacity-60"
              >
                {saving
                  ? "Saving..."
                  : isLive
                    ? createdJobPostId
                      ? "Update posting"
                      : "Create posting"
                    : "Send to HR"}
              </button>
            </div>
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
