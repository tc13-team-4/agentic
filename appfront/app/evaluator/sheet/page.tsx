"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

const RUBRIC_CRITERIA = [
  {
    id: "r1",
    name: "Software architecture",
    weight: "40%",
    optionalQuestions: [
      "Walk through how you decomposed a monolith or modularized a service boundary.",
      "How did you handle data consistency across modules in your payment gateway project?",
    ],
  },
  {
    id: "r2",
    name: "Database skills",
    weight: "30%",
    optionalQuestions: [
      "How do you detect and prevent duplicate rows during a multi-table join?",
      "Which indexing strategy did you use for high-volume reporting queries?",
    ],
  },
  {
    id: "r3",
    name: "Reasoning",
    weight: "20%",
    optionalQuestions: [
      "When requirements are ambiguous, how do you validate assumptions before coding?",
    ],
  },
];

type CriterionRating = 1 | 2 | 3 | 4 | 5 | "N/A";

export default function EvaluatorSheetPage() {
  const [scores, setScores] = useState<Record<string, CriterionRating>>({
    r1: 4,
    r2: 5,
    r3: "N/A",
  });
  const [recommendation, setRecommendation] = useState("Recommend");
  const [notes, setNotes] = useState("");
  const [shownQuestionsFor, setShownQuestionsFor] = useState<string | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const numericScores = Object.values(scores).filter(
    (v): v is 1 | 2 | 3 | 4 | 5 => typeof v === "number"
  );
  const mean =
    numericScores.length > 0
      ? (
          numericScores.reduce((acc, v) => acc + v, 0) / numericScores.length
        ).toFixed(1)
      : null;

  function handleSubmit() {
    if (!notes.trim()) {
      setError("Required observations must be entered before submission.");
      setSubmitted(false);
      return;
    }
    setError(null);
    setSubmitted(true);
  }

  return (
    <DoxaShell defaultRole="external_evaluator">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Assessor · Interview sheet (Mehdi → Candidate A)
          </h1>
          <div className="flex items-center gap-2">
            <span className="rounded-[10px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-3 py-1.5 text-[12px] font-bold text-[#7A1F3D]">
              {mean ? `Rated mean: ${mean} / 5` : "No numeric average (all N/A)"}
            </span>
            <span className="rounded-[10px] border border-[#F1E4E7] bg-[#FDFDFD] px-3 py-1.5 text-[12px] font-bold text-[#002150]">
              Rubric V1 (locked)
            </span>
          </div>
        </div>

        <div className="grid gap-[14px] lg:grid-cols-[1fr_340px]">
          <section className="flex flex-col gap-[12px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            {RUBRIC_CRITERIA.map((c) => (
              <div
                key={c.id}
                className="flex flex-col gap-2 rounded-[12px] border border-[#F1E4E7] p-[12px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-bold text-[#002150]">
                      {c.name}
                    </p>
                    <p className="text-[12px] text-[#7A1F3D]">
                      Weight: {c.weight}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([1, 2, 3, 4, 5, "N/A"] as CriterionRating[]).map((val) => (
                      <button
                        key={String(val)}
                        type="button"
                        disabled={submitted}
                        onClick={() =>
                          setScores((prev) => ({ ...prev, [c.id]: val }))
                        }
                        className={`h-8 min-w-8 cursor-pointer rounded-[8px] px-2 text-[12px] font-bold disabled:opacity-50 ${
                          scores[c.id] === val
                            ? "bg-[#7A1F3D] text-[#FDFDFD]"
                            : "border border-[#BB8E9B] bg-[#FDFDFD] text-[#002150]"
                        }`}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() =>
                      setShownQuestionsFor(
                        shownQuestionsFor === c.id ? null : c.id
                      )
                    }
                    className="cursor-pointer text-[11px] font-bold text-[#7A1F3D] hover:underline"
                  >
                    {shownQuestionsFor === c.id
                      ? "Hide optional questions"
                      : "Suggest optional questions for this criterion"}
                  </button>
                </div>

                {shownQuestionsFor === c.id && (
                  <ul className="rounded-[10px] border border-dashed border-[#BB8E9B] bg-[#F1E4E7]/40 p-2.5 text-[12px] text-[#002150]">
                    {c.optionalQuestions.map((q) => (
                      <li key={q} className="mb-1 last:mb-0">
                        • {q}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                  Recommendation
                </label>
                <select
                  disabled={submitted}
                  value={recommendation}
                  onChange={(e) => setRecommendation(e.target.value)}
                  className="h-[38px] w-full rounded-[8px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 text-[13px]"
                >
                  <option value="Strongly recommend">Strongly recommend</option>
                  <option value="Recommend">Recommend</option>
                  <option value="Reserve">Reserve</option>
                  <option value="Do not recommend">Do not recommend</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#002150]">
                  Observations (required)
                </label>
                <textarea
                  rows={2}
                  disabled={submitted}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Document reasoning and observed evidence..."
                  className="w-full rounded-[8px] border border-[#BB8E9B] p-2 text-[13px]"
                />
              </div>
            </div>

            {error && (
              <p className="text-[12px] font-semibold text-[#7A1F3D]">{error}</p>
            )}
            {submitted && (
              <p className="rounded-[10px] bg-[#F1E4E7]/60 px-3 py-2 text-[12px] font-bold text-emerald-700">
                Human evaluation submitted. Candidate CV access is now revoked.
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={submitted}
                onClick={handleSubmit}
                className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[16px] py-[10px] text-[13px] font-bold text-[#FDFDFD] disabled:opacity-50"
              >
                {submitted ? "Submitted" : "Submit evaluation"}
              </button>
            </div>
          </section>

          <aside className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Assigned CV & job requirements
            </h2>
            {submitted ? (
              <div className="rounded-[12px] border border-dashed border-[#7A1F3D] bg-[#F1E4E7]/45 p-3 text-[12px] font-semibold text-[#7A1F3D]">
                Access revoked: assignment closed after evaluation submission.
              </div>
            ) : (
              <>
                <div className="rounded-[12px] border border-[#F1E4E7] bg-[#F1E4E7]/35 p-3 text-[12px] text-[#002150]">
                  <p className="font-bold text-[#7A1F3D]">
                    Candidate A · CV-0047 (Page 1)
                  </p>
                  <p className="mt-1">
                    4 years building modular TypeScript & PostgreSQL services;
                    led API decomposition for regional payment gateway.
                  </p>
                </div>
                <div className="rounded-[12px] border border-[#F1E4E7] p-3 text-[12px] text-[#002150]">
                  <p className="font-bold text-[#002150]">
                    Job requirements (V1)
                  </p>
                  <p className="mt-1 text-[#7A1F3D]">
                    Day 1: Software architecture, SQL joins, structured
                    reasoning.
                  </p>
                </div>
              </>
            )}
          </aside>
        </div>
      </div>
    </DoxaShell>
  );
}
