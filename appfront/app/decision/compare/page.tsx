"use client";

import { useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { type DoxaRoleId } from "@/lib/workspace/roles";

interface CriterionComparison {
  id: string;
  criterion: string;
  assessorRating: string;
  assessorNote: string;
  managerPct: number | "";
  managerNote: string;
  hrPct: number | "";
  hrNote: string;
}

const CANDIDATE_A_ROWS: CriterionComparison[] = [
  {
    id: "c1",
    criterion: "Software architecture",
    assessorRating: "4 / 5",
    assessorNote: "Clean modular boundaries.",
    managerPct: 80,
    managerNote: "Strong system design.",
    hrPct: 85,
    hrNote: "Aligned with senior expectations.",
  },
  {
    id: "c2",
    criterion: "Database skills",
    assessorRating: "4 / 5",
    assessorNote: "Correct join written in live SQL test.",
    managerPct: 65,
    managerNote: "Did not test duplicate edge cases.",
    hrPct: 85,
    hrNote: "Totals reconciled accurately.",
  },
  {
    id: "c3",
    criterion: "Reasoning",
    assessorRating: "N/A",
    assessorNote: "Not assessed in this session.",
    managerPct: "",
    managerNote: "",
    hrPct: "",
    hrNote: "",
  },
];

export default function DecisionComparePage() {
  const [role, setRole] = useState<DoxaRoleId>("hrd");
  const [selectedCandidate, setSelectedCandidate] = useState<
    "Candidate A" | "Candidate B"
  >("Candidate A");
  const [rows, setRows] = useState<CriterionComparison[]>(CANDIDATE_A_ROWS);
  const [managerApproved, setManagerApproved] = useState(true);
  const [hrApproved, setHrApproved] = useState(false);
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [followUpArea, setFollowUpArea] = useState(
    "Database skills — duplicate key check"
  );
  const [followUpNote, setFollowUpNote] = useState("");
  const [finalAction, setFinalAction] = useState<string | null>(null);

  const canEditManager = role === "manager";
  const canEditHr = role === "hrd";

  function handleRecordDecision() {
    if (role !== "hrd") {
      setFinalAction("Denied: Only HR Director can record the final decision.");
      return;
    }
    if (selectedCandidate === "Candidate B") {
      setFinalAction(
        "Blocked: Candidate B has an incomplete evaluation (Database skills pending from Mehdi)."
      );
      return;
    }
    if (!managerApproved || !hrApproved) {
      setFinalAction(
        "Cannot close yet: Both Samira (HR) and Nassim (Manager) must approve the same proposal."
      );
      return;
    }
    setFinalAction(
      `Recorded joint approval for ${selectedCandidate} (Samira + Nassim agreed).`
    );
  }

  return (
    <DoxaShell activeRole={role} onRoleChange={setRole}>
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Final decision · Full-Stack Developer (2 positions)
          </h1>
          <span className="rounded-[10px] border border-[#BB8E9B] bg-[#F1E4E7]/60 px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]">
            {selectedCandidate === "Candidate B"
              ? "Step 8 · Incomplete evaluation"
              : "Step 9 · Joint approval (HR + Manager)"}
          </span>
        </div>

        <div className="flex flex-wrap gap-[8px]">
          {(["Candidate A", "Candidate B"] as const).map((cand) => (
            <button
              key={cand}
              type="button"
              onClick={() => {
                setSelectedCandidate(cand);
                setHrApproved(false);
                setShowFollowUp(false);
                setFinalAction(null);
              }}
              className={`cursor-pointer rounded-[10px] px-[14px] py-[9px] text-[13px] font-bold ${
                selectedCandidate === cand
                  ? "bg-[#7A1F3D] text-[#FDFDFD]"
                  : "border border-[#BB8E9B] bg-[#FDFDFD] text-[#002150]"
              }`}
            >
              {cand === "Candidate B" ? "Candidate B (Incomplete)" : cand}
            </button>
          ))}
        </div>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_330px]">
          {selectedCandidate === "Candidate B" ? (
            <section className="flex flex-col gap-[12px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[18px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
              <h2 className="text-[15px] font-bold text-[#002150]">
                Candidate B — Evaluation incomplete
              </h2>
              <p className="text-[13px] text-[#002150]/80">
                The final decision cannot be recorded yet because{" "}
                <strong>Database skills</strong> has not been scored by the
                assigned operational assessor.
              </p>
              <div className="rounded-[12px] border border-dashed border-[#BB8E9B] bg-[#F1E4E7]/45 p-3 text-[12px] text-[#7A1F3D]">
                Pending: Mehdi (Operational Assessor) · Due today 17:00
              </div>
              <Link
                href="/evaluator/sheet"
                className="w-fit rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD]"
              >
                Open assessor sheet
              </Link>
            </section>
          ) : (
            <section className="overflow-x-auto rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
              <h2 className="mb-3 text-[15px] font-bold text-[#002150]">
                Three perspectives per criterion (Candidate A)
              </h2>
              <table className="w-full min-w-[680px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#F1E4E7] font-bold text-[#7A1F3D]">
                    <th className="py-2">Criterion</th>
                    <th className="py-2">Assessor (1–5 / N/A)</th>
                    <th className="py-2">Nassim (0–100%)</th>
                    <th className="py-2">Samira (0–100%)</th>
                    <th className="py-2">Gap</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const hasBoth =
                      typeof row.managerPct === "number" &&
                      typeof row.hrPct === "number";
                    const gap = hasBoth
                      ? Math.abs(
                          (row.managerPct as number) - (row.hrPct as number)
                        )
                      : null;

                    return (
                      <tr
                        key={row.id}
                        className="border-b border-[#F1E4E7]/60 align-top"
                      >
                        <td className="py-3 font-bold text-[#002150]">
                          {row.criterion}
                        </td>
                        <td className="py-3 pr-2">
                          <p className="font-bold text-[#002150]">
                            {row.assessorRating}
                          </p>
                          <p className="text-[#7A1F3D]">{row.assessorNote}</p>
                        </td>
                        <td className="py-3 pr-2">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={!canEditManager}
                            value={row.managerPct}
                            placeholder="Pending"
                            onChange={(e) => {
                              const val =
                                e.target.value === ""
                                  ? ""
                                  : Math.max(
                                      0,
                                      Math.min(100, Number(e.target.value))
                                    );
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, managerPct: val } : r
                                )
                              );
                            }}
                            className="w-20 rounded-[6px] border border-[#BB8E9B] px-2 py-1 font-bold text-[#002150] disabled:bg-[#F1E4E7]/40"
                          />
                          <p className="mt-1 text-[#002150]/80">
                            {row.managerNote || "—"}
                          </p>
                        </td>
                        <td className="py-3 pr-2">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={!canEditHr}
                            value={row.hrPct}
                            placeholder="Pending"
                            onChange={(e) => {
                              const val =
                                e.target.value === ""
                                  ? ""
                                  : Math.max(
                                      0,
                                      Math.min(100, Number(e.target.value))
                                    );
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, hrPct: val } : r
                                )
                              );
                            }}
                            className="w-20 rounded-[6px] border border-[#BB8E9B] px-2 py-1 font-bold text-[#002150] disabled:bg-[#F1E4E7]/40"
                          />
                          <p className="mt-1 text-[#002150]/80">
                            {row.hrNote || "—"}
                          </p>
                        </td>
                        <td className="py-3">
                          {gap === null ? (
                            <span className="text-[#BB8E9B]">Pending</span>
                          ) : gap > 0 ? (
                            <span className="rounded-[8px] bg-[#F1E4E7] px-2 py-0.5 font-bold text-[#7A1F3D]">
                              {gap} pts
                            </span>
                          ) : (
                            <span className="font-bold text-emerald-700">
                              0 pts
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          <aside className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Joint approval
            </h2>

            <label className="flex items-center gap-2 text-[12px] font-semibold text-[#002150]">
              <input
                type="checkbox"
                disabled={!canEditManager}
                checked={managerApproved}
                onChange={(e) => setManagerApproved(e.target.checked)}
                className="accent-[#7A1F3D]"
              />
              Nassim (Manager) approves {selectedCandidate}
            </label>

            <label className="flex items-center gap-2 text-[12px] font-semibold text-[#002150]">
              <input
                type="checkbox"
                disabled={!canEditHr}
                checked={hrApproved}
                onChange={(e) => setHrApproved(e.target.checked)}
                className="accent-[#7A1F3D]"
              />
              Samira (HR Director) approves {selectedCandidate}
            </label>

            <button
              type="button"
              onClick={handleRecordDecision}
              className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD]"
            >
              Record final decision
            </button>

            <button
              type="button"
              onClick={() => setShowFollowUp((v) => !v)}
              className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[10px] text-center text-[13px] font-bold text-[#7A1F3D]"
            >
              {showFollowUp
                ? "Hide follow-up form"
                : "Request more evaluation"}
            </button>

            {showFollowUp && (
              <div className="flex flex-col gap-2 rounded-[12px] border border-dashed border-[#BB8E9B] bg-[#F1E4E7]/35 p-3">
                <input
                  type="text"
                  value={followUpArea}
                  onChange={(e) => setFollowUpArea(e.target.value)}
                  className="h-[32px] rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-2 text-[12px]"
                />
                <textarea
                  rows={2}
                  value={followUpNote}
                  onChange={(e) => setFollowUpNote(e.target.value)}
                  placeholder="Instructions for follow-up assessor..."
                  className="rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] p-2 text-[12px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setFinalAction(
                      `Follow-up evaluation requested for "${followUpArea}". Decision remains open.`
                    );
                    setShowFollowUp(false);
                  }}
                  className="cursor-pointer rounded-[8px] bg-[#7A1F3D] py-1.5 text-[12px] font-bold text-[#FDFDFD]"
                >
                  Send follow-up request
                </button>
              </div>
            )}

            {finalAction && (
              <p className="rounded-[10px] bg-[#F1E4E7] p-2.5 text-[12px] font-bold text-[#7A1F3D]">
                {finalAction}
              </p>
            )}
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
