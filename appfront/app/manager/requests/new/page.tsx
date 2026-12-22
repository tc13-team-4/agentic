"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { type DoxaRoleId } from "@/lib/workspace/roles";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi } from "@/lib/api/doxa-api";
import {
  VACANCY_LOCATIONS,
  type DecisionRecord,
  type RequestReason,
  type StaffingRequestDraft,
  type StaffingValidationErrors,
  type WorkMode,
} from "@/lib/staffing/types";
import {
  attemptTransitionToReview,
  canAuthorRequest,
  createDefaultStaffingDraft,
  createEmptyVacancy,
  summarizeVacanciesByLocation,
} from "@/lib/staffing/validation";

interface SkillPill {
  id: string;
  label: string;
  bucket: "day1" | "learnable";
}

const INITIAL_SKILLS: SkillPill[] = [
  { id: "s1", label: "French + English fluent", bucket: "day1" },
  { id: "s2", label: "Account management", bucket: "day1" },
  { id: "s3", label: "TypeScript & React / Next.js", bucket: "day1" },
  { id: "s4", label: "CRM tools · ~3 weeks", bucket: "learnable" },
  { id: "s5", label: "Docker orchestration · ~2 weeks", bucket: "learnable" },
];

export default function ManagerNewRequestPage() {
  const router = useRouter();
  const { state, syncManagerRequests, appendAuditEvent } = useDoxaDemo();
  const [role, setRole] = useState<DoxaRoleId>("manager");
  const [submitting, setSubmitting] = useState(false);
  const [draft, setDraft] = useState<StaffingRequestDraft>(
    createDefaultStaffingDraft
  );
  const [skills, setSkills] = useState<SkillPill[]>(INITIAL_SKILLS);
  const [newSkillText, setNewSkillText] = useState("");
  const [experienceYears, setExperienceYears] = useState("3 years");
  const [neededBy, setNeededBy] = useState("Start of next quarter");
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [errors, setErrors] = useState<StaffingValidationErrors>({
    vacancyErrors: {},
  });
  const [deniedBanner, setDeniedBanner] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);

  const isManager = canAuthorRequest(role);
  const { totalHeadcount, byLocation } = summarizeVacanciesByLocation(
    draft.vacancies
  );

  const day1Skills = skills.filter((s) => s.bucket === "day1");
  const learnableSkills = skills.filter((s) => s.bucket === "learnable");

  const completedChecks = [
    Boolean(draft.title.trim()),
    Boolean(draft.department.trim()),
    Boolean(draft.responsibilities.trim()),
    day1Skills.length > 0,
    draft.vacancies.length > 0 && totalHeadcount > 0,
  ].filter(Boolean).length;
  const completeness = Math.round((completedChecks / 5) * 100);

  function syncSkillsToDraft(updated: SkillPill[]) {
    setSkills(updated);
    setDraft((prev) => ({
      ...prev,
      essentialSkills: updated
        .filter((s) => s.bucket === "day1")
        .map((s) => s.label)
        .join(", "),
      trainableSkills: updated
        .filter((s) => s.bucket === "learnable")
        .map((s) => s.label)
        .join(", "),
    }));
  }

  function moveSkill(id: string) {
    if (!isManager) return;
    const updated = skills.map((s) =>
      s.id === id
        ? {
            ...s,
            bucket:
              s.bucket === "day1"
                ? ("learnable" as const)
                : ("day1" as const),
          }
        : s
    );
    syncSkillsToDraft(updated);
  }

  function addSkill() {
    if (!isManager || !newSkillText.trim()) return;
    const updated: SkillPill[] = [
      ...skills,
      { id: `s-${Date.now()}`, label: newSkillText.trim(), bucket: "day1" },
    ];
    syncSkillsToDraft(updated);
    setNewSkillText("");
  }

  function handleSaveDraft() {
    if (!isManager) {
      setDeniedBanner(
        "Access denied: Only Hiring Manager can save a staffing request draft."
      );
      return;
    }
    setDeniedBanner(null);
    setDraftSavedAt(new Date().toLocaleTimeString());
  }

  function handlePreview() {
    const result = attemptTransitionToReview(role, draft, decisions);
    setErrors(result.errors);
    setDecisions(result.decisions);
    if (!result.ok) {
      setDeniedBanner(
        result.deniedReason ??
          "Please fix the highlighted validation errors before previewing."
      );
      return;
    }
    setDeniedBanner(null);
    setStep("review");
  }

  async function handleSubmitToHr() {
    if (!isManager) {
      setDeniedBanner(
        "Access denied: Only Hiring Manager can submit a staffing request."
      );
      return;
    }
    setSubmitting(true);
    setDeniedBanner(null);
    try {
      if (state.session?.accessToken) {
        await doxaApi.createManagerRequest(state.session.accessToken, {
          job_title: draft.title.trim(),
          job_responsibility: draft.responsibilities.trim(),
          required_skills: day1Skills.map((s) => s.label),
          number_of_positions: totalHeadcount,
          additional_info: `Locations: ${byLocation
            .map((b) => `${b.location} x${b.count}`)
            .join(", ")} | Learnable: ${learnableSkills
            .map((s) => s.label)
            .join(", ")}`,
        });
        await syncManagerRequests();
      }
      appendAuditEvent({
        date: "Today",
        actor: state.session?.name || "Nassim (Hiring Manager)",
        version: "Pre-profile",
        summary: `Submitted staffing request: ${draft.title} (${totalHeadcount})`,
        detail: `Locations: ${byLocation
          .map((b) => `${b.location} ×${b.count}`)
          .join(", ")}`,
      });
      router.push("/manager/requests");
    } catch (err) {
      setDeniedBanner(
        err instanceof Error ? err.message : "Failed to submit staffing request."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DoxaShell activeRole={role} onRoleChange={setRole}>
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-bold text-[#7A1F3D]">
              {step === "edit"
                ? "New staffing request · day-1 vs learnable skills"
                : "Preview staffing request (unsent draft)"}
            </h1>
            <p className="text-[12px] text-[#002150]/80">
              Positions: {totalHeadcount} total (
              {byLocation.map((b) => `${b.location} ×${b.count}`).join(", ") ||
                "none"}
              )
            </p>
          </div>
          <span className="rounded-[10px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-3 py-1.5 text-[12px] font-bold text-[#7A1F3D]">
            {isManager ? "Hiring Manager · Editable" : "Read-only · Restricted"}
          </span>
        </div>

        {deniedBanner && (
          <div
            role="alert"
            className="rounded-[14px] border-2 border-[#7A1F3D] bg-[#F1E4E7] px-4 py-3 text-[13px] font-semibold text-[#7A1F3D]"
          >
            {deniedBanner}
          </div>
        )}

        {draftSavedAt && (
          <div
            role="status"
            className="rounded-[14px] border border-[#BB8E9B] bg-[#F1E4E7]/60 px-4 py-2 text-[12px] font-bold text-[#002150]"
          >
            Draft kept editable locally (saved at {draftSavedAt}). Submission
            persistence follows in the next ticket.
          </div>
        )}

        {step === "review" ? (
          <section className="flex flex-col gap-4 rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[20px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F1E4E7] pb-4">
              <div>
                <span className="rounded-[8px] bg-[#F1E4E7] px-2.5 py-1 text-[11px] font-bold text-[#7A1F3D]">
                  PREVIEW MODE · UNSENT
                </span>
                <h2 className="mt-2 text-[18px] font-bold text-[#002150]">
                  {draft.title}
                </h2>
                <p className="text-[13px] text-[#7A1F3D]">
                  {draft.department} · Needed by: {neededBy} · Experience:{" "}
                  {experienceYears}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep("edit")}
                  className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D] hover:bg-[#F1E4E7]/50"
                >
                  ← Edit request
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitToHr}
                  className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831] disabled:opacity-50"
                >
                  {submitting ? "Submitting..." : "Submit to HR"}
                </button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[14px] border border-[#F1E4E7] p-4">
                <h3 className="text-[13px] font-bold text-[#002150]">
                  Reason & conditional details
                </h3>
                <p className="mt-1 text-[13px] text-[#7A1F3D]">
                  Reason:{" "}
                  <strong className="text-[#002150]">{draft.reason}</strong>
                </p>
                {draft.reason === "replacement" && (
                  <p className="mt-1 text-[12px] text-[#002150]/80">
                    Replacing: {draft.replacedEmployee} (handover{" "}
                    {draft.handoverDate})
                  </p>
                )}
                {draft.reason === "new-position" && (
                  <p className="mt-1 text-[12px] text-[#002150]/80">
                    Budget code: {draft.budgetCode}
                  </p>
                )}
                {draft.reason === "activity-increase" && (
                  <p className="mt-1 text-[12px] text-[#002150]/80">
                    {draft.growthJustification}
                  </p>
                )}
              </div>

              <div className="rounded-[14px] border border-[#F1E4E7] p-4">
                <h3 className="text-[13px] font-bold text-[#002150]">
                  Responsibilities
                </h3>
                <p className="mt-1 text-[13px] text-[#002150]/80">
                  {draft.responsibilities}
                </p>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-[14px] font-bold text-[#002150]">
                Vacancies by location ({totalHeadcount} total)
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {draft.vacancies.map((v) => (
                  <div
                    key={v.id}
                    className="rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7]/35 p-3"
                  >
                    <p className="text-[13px] font-bold text-[#002150]">
                      {v.location} ×{v.headcount}
                    </p>
                    <p className="text-[12px] font-semibold text-[#7A1F3D]">
                      {v.roleFocus}
                    </p>
                    <p className="mt-1 text-[11px] text-[#002150]/75">
                      {v.workMode} ·{" "}
                      {v.workMode === "remote" ? v.remoteNote : v.siteAddress}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[14px] border border-dashed border-[#BB8E9B] p-4">
                <h3 className="text-[13px] font-bold text-[#002150]">
                  Needed on day 1
                </h3>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {day1Skills.map((s) => (
                    <li
                      key={s.id}
                      className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-2.5 py-1 text-[12px] font-bold text-[#7A1F3D]"
                    >
                      {s.label}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-[14px] border border-dashed border-[#BB8E9B] p-4">
                <h3 className="text-[13px] font-bold text-[#002150]">
                  Can be learned after hiring
                </h3>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {learnableSkills.map((s) => (
                    <li
                      key={s.id}
                      className="rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-2.5 py-1 text-[12px] font-bold text-[#7A1F3D]"
                    >
                      {s.label}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        ) : (
          <div className="grid gap-[14px] lg:grid-cols-[430px_1fr]">
            {/* Left card */}
            <section className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                  Job title
                </label>
                <input
                  type="text"
                  disabled={!isManager}
                  value={draft.title}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, title: e.target.value }))
                  }
                  className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] px-[10px] text-[13px] text-[#002150] outline-none focus:border-[#7A1F3D] disabled:bg-[#F1E4E7]/40"
                />
                {errors.title && (
                  <p className="mt-1 text-[11px] font-semibold text-[#7A1F3D]">
                    {errors.title}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                  Reason
                </label>
                <select
                  disabled={!isManager}
                  value={draft.reason}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      reason: e.target.value as RequestReason,
                    }))
                  }
                  className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-[10px] text-[13px] text-[#002150] outline-none focus:border-[#7A1F3D]"
                >
                  <option value="activity-increase">
                    New contracts / Activity increase
                  </option>
                  <option value="replacement">Replacement (Departure)</option>
                  <option value="new-position">Creation of new position</option>
                </select>
              </div>

              {draft.reason === "replacement" && (
                <div className="grid gap-2 rounded-[10px] bg-[#F1E4E7]/40 p-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#002150]">
                      Replaced employee / role
                    </label>
                    <input
                      type="text"
                      disabled={!isManager}
                      value={draft.replacedEmployee}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          replacedEmployee: e.target.value,
                        }))
                      }
                      className="h-[34px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                    />
                    {errors.replacedEmployee && (
                      <p className="mt-1 text-[11px] text-[#7A1F3D]">
                        {errors.replacedEmployee}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#002150]">
                      Handover date
                    </label>
                    <input
                      type="date"
                      disabled={!isManager}
                      value={draft.handoverDate}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          handoverDate: e.target.value,
                        }))
                      }
                      className="h-[34px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                    />
                    {errors.handoverDate && (
                      <p className="mt-1 text-[11px] text-[#7A1F3D]">
                        {errors.handoverDate}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {draft.reason === "new-position" && (
                <div className="rounded-[10px] bg-[#F1E4E7]/40 p-2.5">
                  <label className="mb-1 block text-[11px] font-bold text-[#002150]">
                    Budget approval code
                  </label>
                  <input
                    type="text"
                    disabled={!isManager}
                    value={draft.budgetCode}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, budgetCode: e.target.value }))
                    }
                    placeholder="e.g. BUD-2026-ENG-04"
                    className="h-[34px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                  />
                  {errors.budgetCode && (
                    <p className="mt-1 text-[11px] text-[#7A1F3D]">
                      {errors.budgetCode}
                    </p>
                  )}
                </div>
              )}

              {draft.reason === "activity-increase" && (
                <div className="rounded-[10px] bg-[#F1E4E7]/40 p-2.5">
                  <label className="mb-1 block text-[11px] font-bold text-[#002150]">
                    Business justification
                  </label>
                  <textarea
                    rows={2}
                    disabled={!isManager}
                    value={draft.growthJustification}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        growthJustification: e.target.value,
                      }))
                    }
                    className="w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] p-2 text-[12px]"
                  />
                  {errors.growthJustification && (
                    <p className="mt-1 text-[11px] text-[#7A1F3D]">
                      {errors.growthJustification}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                    Number of positions
                  </label>
                  <div className="flex h-[36px] items-center rounded-[8px] border border-[#BB8E9B] px-[10px] text-[13px] font-bold text-[#7A1F3D]">
                    {totalHeadcount}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                    Needed by
                  </label>
                  <input
                    type="text"
                    disabled={!isManager}
                    value={neededBy}
                    onChange={(e) => setNeededBy(e.target.value)}
                    className="h-[36px] w-full rounded-[8px] border border-[#BB8E9B] px-[10px] text-[13px] text-[#002150]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                  Responsibilities
                </label>
                <textarea
                  rows={3}
                  disabled={!isManager}
                  value={draft.responsibilities}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      responsibilities: e.target.value,
                    }))
                  }
                  className="w-full rounded-[8px] border border-[#BB8E9B] p-[10px] text-[13px] text-[#002150] outline-none focus:border-[#7A1F3D]"
                />
                {errors.responsibilities && (
                  <p className="mt-1 text-[11px] font-semibold text-[#7A1F3D]">
                    {errors.responsibilities}
                  </p>
                )}
              </div>

              {/* Multi-location vacancies */}
              <div className="border-t border-[#F1E4E7] pt-2">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] font-bold text-[#002150]">
                    Locations
                  </span>
                  <button
                    type="button"
                    disabled={!isManager}
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        vacancies: [
                          ...p.vacancies,
                          createEmptyVacancy(p.vacancies.length + 1),
                        ],
                      }))
                    }
                    className="cursor-pointer rounded-[8px] border border-[#7A1F3D] px-2.5 py-1 text-[11px] font-bold text-[#7A1F3D] disabled:opacity-50"
                  >
                    + Add location
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  {draft.vacancies.map((v) => {
                    const vErr = errors.vacancyErrors[v.id];
                    async function handleSubmitToHr() {
    if (!isManager) {
      setDeniedBanner(
        "Access denied: Only Hiring Manager can submit a staffing request."
      );
      return;
    }
    setSubmitting(true);
    setDeniedBanner(null);
    try {
      if (state.session?.accessToken) {
        await doxaApi.createManagerRequest(state.session.accessToken, {
          job_title: draft.title.trim(),
          job_responsibility: draft.responsibilities.trim(),
          required_skills: day1Skills.map((s) => s.label),
          number_of_positions: totalHeadcount,
          additional_info: `Locations: ${byLocation
            .map((b) => `${b.location} x${b.count}`)
            .join(", ")} | Learnable: ${learnableSkills
            .map((s) => s.label)
            .join(", ")}`,
        });
        await syncManagerRequests();
      }
      appendAuditEvent({
        date: "Today",
        actor: state.session?.name || "Nassim (Hiring Manager)",
        version: "Pre-profile",
        summary: `Submitted staffing request: ${draft.title} (${totalHeadcount})`,
        detail: `Locations: ${byLocation
          .map((b) => `${b.location} ×${b.count}`)
          .join(", ")}`,
      });
      router.push("/manager/requests");
    } catch (err) {
      setDeniedBanner(
        err instanceof Error ? err.message : "Failed to submit staffing request."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
                      <div
                        key={v.id}
                        className="rounded-[10px] border border-[#F1E4E7] bg-[#F1E4E7]/35 p-2.5"
                      >
                        <div className="grid grid-cols-[1fr_72px_auto] gap-2">
                          <select
                            disabled={!isManager}
                            value={v.location}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                vacancies: p.vacancies.map((item) =>
                                  item.id === v.id
                                    ? {
                                        ...item,
                                        location: e.target
                                          .value as (typeof VACANCY_LOCATIONS)[number],
                                      }
                                    : item
                                ),
                              }))
                            }
                            className="h-[32px] rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px] font-bold"
                          >
                            {VACANCY_LOCATIONS.map((loc) => (
                              <option key={loc} value={loc}>
                                {loc}
                              </option>
                            ))}
                          </select>

                          <input
                            type="number"
                            min={1}
                            disabled={!isManager}
                            value={v.headcount}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const parsed =
                                raw === "" ? "" : Number.parseInt(raw, 10);
                              setDraft((p) => ({
                                ...p,
                                vacancies: p.vacancies.map((item) =>
                                  item.id === v.id
                                    ? { ...item, headcount: parsed }
                                    : item
                                ),
                              }));
                            }}
                            className="h-[32px] rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                          />

                          <button
                            type="button"
                            disabled={!isManager || draft.vacancies.length <= 1}
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                vacancies: p.vacancies.filter(
                                  (item) => item.id !== v.id
                                ),
                              }))
                            }
                            className="cursor-pointer rounded-[8px] px-2 text-[11px] font-bold text-[#7A1F3D] hover:underline disabled:opacity-40"
                          >
                            Remove
                          </button>
                        </div>

                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            disabled={!isManager}
                            value={v.roleFocus}
                            placeholder="Role focus"
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                vacancies: p.vacancies.map((item) =>
                                  item.id === v.id
                                    ? { ...item, roleFocus: e.target.value }
                                    : item
                                ),
                              }))
                            }
                            className="h-[30px] rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                          />
                          <select
                            disabled={!isManager}
                            value={v.workMode}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                vacancies: p.vacancies.map((item) =>
                                  item.id === v.id
                                    ? {
                                        ...item,
                                        workMode: e.target.value as WorkMode,
                                      }
                                    : item
                                ),
                              }))
                            }
                            className="h-[30px] rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                          >
                            <option value="onsite">Onsite</option>
                            <option value="hybrid">Hybrid</option>
                            <option value="remote">Remote</option>
                          </select>
                        </div>

                        <input
                          type="text"
                          disabled={!isManager}
                          value={
                            v.workMode === "remote" ? v.remoteNote : v.siteAddress
                          }
                          placeholder={
                            v.workMode === "remote"
                              ? "Remote eligibility / timezone"
                              : "Site / office address"
                          }
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              vacancies: p.vacancies.map((item) =>
                                item.id === v.id
                                  ? v.workMode === "remote"
                                    ? { ...item, remoteNote: e.target.value }
                                    : { ...item, siteAddress: e.target.value }
                                  : item
                              ),
                            }))
                          }
                          className="mt-2 h-[30px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                        />

                        {(vErr?.headcount ||
                          vErr?.roleFocus ||
                          vErr?.siteAddress ||
                          vErr?.remoteNote) && (
                          <p className="mt-1 text-[11px] font-semibold text-[#7A1F3D]">
                            {vErr.headcount ||
                              vErr.roleFocus ||
                              vErr.siteAddress ||
                              vErr.remoteNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Right card */}
            <section className="flex flex-col gap-[12px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[#002150]">
                  Skills: click to move between Day-1 and Learnable
                </h2>
                <div className="flex gap-2">
                  <input
                    type="text"
                    disabled={!isManager}
                    value={newSkillText}
                    onChange={(e) => setNewSkillText(e.target.value)}
                    placeholder="Add skill..."
                    className="h-[32px] rounded-[8px] border border-[#BB8E9B] px-2.5 text-[12px]"
                  />
                  <button
                    type="button"
                    disabled={!isManager}
                    onClick={addSkill}
                    className="cursor-pointer rounded-[8px] bg-[#7A1F3D] px-3 py-1 text-[12px] font-bold text-[#FDFDFD]"
                  >
                    + Add
                  </button>
                </div>
              </div>

              <div className="grid flex-1 gap-[10px] md:grid-cols-3">
                <div className="flex flex-col gap-[8px] rounded-[14px] border border-dashed border-[#BB8E9B] bg-[#FDFDFD] p-[12px]">
                  <h3 className="text-[13px] font-bold text-[#002150]">
                    Needed on day 1
                  </h3>
                  {day1Skills.map((skill) => (
                    <button
                      key={skill.id}
                      type="button"
                      disabled={!isManager}
                      onClick={() => moveSkill(skill.id)}
                      className="cursor-pointer rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] p-[8px] text-left text-[12px] font-bold text-[#7A1F3D] transition hover:bg-[#F1E4E7]/50"
                    >
                      {skill.label} →
                    </button>
                  ))}
                </div>

                <div className="flex flex-col gap-[8px] rounded-[14px] border border-dashed border-[#BB8E9B] bg-[#FDFDFD] p-[12px]">
                  <h3 className="text-[13px] font-bold text-[#002150]">
                    Can be learned (time)
                  </h3>
                  {learnableSkills.map((skill) => (
                    <button
                      key={skill.id}
                      type="button"
                      disabled={!isManager}
                      onClick={() => moveSkill(skill.id)}
                      className="cursor-pointer rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] p-[8px] text-left text-[12px] font-bold text-[#7A1F3D] transition hover:bg-[#F1E4E7]/50"
                    >
                      ← {skill.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col gap-[8px] rounded-[14px] border border-dashed border-[#BB8E9B] bg-[#FDFDFD] p-[12px]">
                  <h3 className="text-[13px] font-bold text-[#002150]">
                    Experience level
                  </h3>
                  <input
                    type="text"
                    disabled={!isManager}
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                    className="h-[34px] rounded-[8px] border border-[#BB8E9B] px-2.5 text-[12px] text-[#002150]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F1E4E7] pt-3">
                <p className="text-[12px] font-bold text-[#7A1F3D]">
                  Completeness: {completeness}%
                </p>
                <div className="flex gap-[8px]">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    className="cursor-pointer rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]"
                  >
                    Save draft
                  </button>
                  <button
                    type="button"
                    onClick={handlePreview}
                    className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
                  >
                    Review & Preview
                  </button>
                </div>
              </div>

              {decisions.length > 0 && (
                <div className="rounded-[10px] bg-[#F1E4E7]/45 p-3">
                  <p className="text-[11px] font-bold uppercase text-[#7A1F3D]">
                    Recorded decisions
                  </p>
                  {decisions.slice(0, 3).map((d) => (
                    <p key={d.id} className="mt-1 text-[12px] text-[#002150]">
                      <span
                        className={
                          d.outcome === "denied"
                            ? "font-bold text-[#7A1F3D]"
                            : "font-bold text-emerald-700"
                        }
                      >
                        [{d.outcome.toUpperCase()}]
                      </span>{" "}
                      {d.summary}
                    </p>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </DoxaShell>
  );
}
