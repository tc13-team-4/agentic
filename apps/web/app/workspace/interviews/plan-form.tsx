"use client";

import type { components } from "@doxa/api-client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { previewPlan } from "./actions";
import PlanReview, { type Plan } from "./plan-review";

type Unscheduled = components["schemas"]["Unscheduled"];

/** Plans every waiting interview of one campaign, without the assistant. */
export default function PlanForm({ items }: { items: Unscheduled[] }) {
  const router = useRouter();
  const campaigns = [
    ...new Map(items.map((u) => [u.campaign.id, u.campaign])).values(),
  ];
  const [chosen, setChosen] = useState("");
  const [duration, setDuration] = useState("60");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  // A new preview starts with fresh invitation details.
  const [previews, setPreviews] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // The chosen campaign leaves the list once all its interviews are planned.
  const campaign = campaigns.find((c) => c.id === chosen) ?? campaigns[0];
  if (!campaign && !plan && !notice) return null;

  async function preview(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const result = await previewPlan(campaign.id, {
      duration_minutes: Number(duration),
      starts_on: from,
      ends_on: to,
    }).catch(() => ({ data: undefined, error: undefined }));
    setBusy(false);
    setPlan(result.data ?? null);
    setPreviews((n) => n + 1);
    if (!result.data)
      setError(result.error ?? "Doxa is unavailable. Try again shortly.");
  }

  return (
    <section aria-labelledby="plan-title">
      <h2 id="plan-title">Plan interviews</h2>
      <p className="campaign-meta">
        Find an assessor and a time for every waiting interview of a campaign.
        You review the plan before anything is booked.
      </p>
      {campaign && (
        <form onSubmit={preview} className="interview-form plan-form">
          <label>
            Campaign
            <select
              value={campaign.id}
              onChange={(e) => setChosen(e.target.value)}
            >
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} · {c.reference}
                </option>
              ))}
            </select>
          </label>
          <label>
            Minutes per interview
            <input
              type="number"
              min={15}
              max={240}
              step={5}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              required
            />
          </label>
          <label>
            From
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              required
            />
          </label>
          <label>
            To
            <input
              type="date"
              min={from}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              required
            />
          </label>
          <button
            className={plan ? "secondary" : "request-action"}
            disabled={busy}
          >
            {busy ? "Checking…" : "Preview plan"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-3">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3">
          {notice}
        </p>
      )}
      {plan && (
        <div className="mt-6">
          <PlanReview
            key={previews}
            initial={plan}
            confirmed={(count) => {
              setPlan(null);
              setNotice(
                `${count} interview${count === 1 ? "" : "s"} confirmed.`,
              );
              router.refresh();
            }}
            dismiss={() => setPlan(null)}
          />
        </div>
      )}
    </section>
  );
}
