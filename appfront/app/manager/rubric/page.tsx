"use client";

import { useState } from "react";
import { DoxaShell } from "@/components/layout/DoxaShell";

interface RubricCriterion {
  id: string;
  name: string;
  skill: string;
  weight: number;
  goodAnswer: string;
}

const INITIAL_CRITERIA: RubricCriterion[] = [
  {
    id: "c1",
    name: "Client negotiation",
    skill: "Sales",
    weight: 30,
    goodAnswer: "Handles objections with concrete ROI examples",
  },
  {
    id: "c2",
    name: "CRM tools",
    skill: "Tools",
    weight: 20,
    goodAnswer: "Explains pipeline hygiene and follow-up cadence",
  },
  {
    id: "c3",
    name: "French + English",
    skill: "Languages",
    weight: 20,
    goodAnswer: "Clear business fluency in both languages",
  },
  {
    id: "c4",
    name: "Reasoning",
    skill: "Method",
    weight: 30,
    goodAnswer: "Structures ambiguous problems step by step",
  },
];

export default function ManagerRubricPage() {
  const [criteria, setCriteria] = useState<RubricCriterion[]>(INITIAL_CRITERIA);
  const totalWeight = criteria.reduce((sum, c) => sum + c.weight, 0);

  function addCriterion() {
    setCriteria((prev) => [
      ...prev,
      {
        id: `c-${Date.now()}`,
        name: "New criterion",
        skill: "Domain",
        weight: 0,
        goodAnswer: "Describe expected evidence",
      },
    ]);
  }

  return (
    <DoxaShell defaultRole="manager">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          Manager · Evaluation rubric
        </h1>

        <div className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          <div className="hidden grid-cols-[180px_140px_90px_1fr] gap-2 text-[12px] font-bold text-[#7A1F3D] md:grid">
            <span>Criterion</span>
            <span>Skill assessed</span>
            <span>Weight</span>
            <span>What a good answer looks like</span>
          </div>

          {criteria.map((c) => (
            <div
              key={c.id}
              className="grid gap-2 rounded-[10px] border border-[#F1E4E7] p-2 md:grid-cols-[180px_140px_90px_1fr] md:items-center"
            >
              <input
                type="text"
                value={c.name}
                onChange={(e) =>
                  setCriteria((prev) =>
                    prev.map((item) =>
                      item.id === c.id ? { ...item, name: e.target.value } : item
                    )
                  )
                }
                className="rounded-[8px] border border-[#BB8E9B] px-2 py-1 text-[13px] font-bold text-[#002150]"
              />
              <input
                type="text"
                value={c.skill}
                onChange={(e) =>
                  setCriteria((prev) =>
                    prev.map((item) =>
                      item.id === c.id
                        ? { ...item, skill: e.target.value }
                        : item
                    )
                  )
                }
                className="rounded-[8px] border border-[#BB8E9B] px-2 py-1 text-[13px] text-[#002150]"
              />
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={c.weight}
                  onChange={(e) =>
                    setCriteria((prev) =>
                      prev.map((item) =>
                        item.id === c.id
                          ? {
                              ...item,
                              weight: Number.parseInt(
                                e.target.value || "0",
                                10
                              ),
                            }
                          : item
                      )
                    )
                  }
                  className="w-16 rounded-[8px] border border-[#BB8E9B] px-2 py-1 text-[13px] text-[#002150]"
                />
                <span className="text-[12px] text-[#7A1F3D]">%</span>
              </div>
              <input
                type="text"
                value={c.goodAnswer}
                onChange={(e) =>
                  setCriteria((prev) =>
                    prev.map((item) =>
                      item.id === c.id
                        ? { ...item, goodAnswer: e.target.value }
                        : item
                    )
                  )
                }
                className="rounded-[8px] border border-[#BB8E9B] px-2 py-1 text-[13px] text-[#002150]"
              />
            </div>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={addCriterion}
              className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-[14px] py-[9px] text-[13px] font-bold text-[#7A1F3D]"
            >
              + Add criterion
            </button>

            <p
              className={`text-[12px] font-bold ${
                totalWeight === 100 ? "text-emerald-700" : "text-[#7A1F3D]"
              }`}
            >
              Total weight: {totalWeight}%{" "}
              {totalWeight === 100 ? "✓" : "(must equal 100%)"} · Shared with
              every evaluator and locked after the first interview.
            </p>
          </div>
        </div>
      </div>
    </DoxaShell>
  );
}
