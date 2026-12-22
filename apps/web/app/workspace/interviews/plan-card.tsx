"use client";

import "../campaigns/campaigns.css";
import "./interviews.css";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { z } from "zod";
import type { BlockProps } from "../assistant/blocks";
import { previewPlan } from "./actions";
import PlanReview, { type Plan } from "./plan-review";

// What services/ai/assistant/plan.py read from the coordinator's messages.
const request = z.strictObject({
  campaign: z.uuid(),
  title: z.string(),
  duration_minutes: z.int(),
  starts_on: z.iso.date(),
  ends_on: z.iso.date(),
});

/** Renders the assistant's "interview_plan" block with the plan Axum computes. */
export default function PlanCard({ data, settled, settle }: BlockProps) {
  const router = useRouter();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const parsed = request.safeParse(data);
  const key = parsed.success ? JSON.stringify(parsed.data) : "";

  useEffect(() => {
    if (!key || settled) return;
    let current = true;
    const { campaign, duration_minutes, starts_on, ends_on } = request.parse(
      JSON.parse(key),
    );
    void previewPlan(campaign, { duration_minutes, starts_on, ends_on })
      .catch(() => ({ data: undefined, error: undefined }))
      .then((result) => {
        if (!current) return;
        if (result.data) setPlan(result.data);
        else
          setError(result.error ?? "Doxa is unavailable. Try again shortly.");
      });
    return () => {
      current = false;
    };
  }, [key, settled, attempt]);

  if (!parsed.success)
    return <p role="alert">This plan could not be shown. Ask again.</p>;
  return (
    <section
      className="action-card"
      aria-label={"Interview plan for " + parsed.data.title}
    >
      {settled ? (
        <p role="status" className="action-result">
          {settled === "Interviews confirmed."
            ? "Interviews confirmed. They are in the interview schedule."
            : "Plan dismissed. Nothing was booked or sent."}
        </p>
      ) : plan ? (
        <PlanReview
          initial={plan}
          assisted
          confirmed={() => {
            settle("Interviews confirmed.");
            router.refresh();
          }}
          dismiss={() => settle("Preview dismissed.")}
        />
      ) : error ? (
        <div role="alert" className="action-result">
          <p>{error}</p>
          <button
            type="button"
            className="choice"
            onClick={() => {
              setError("");
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : (
        <p role="status">Checking availability…</p>
      )}
    </section>
  );
}
