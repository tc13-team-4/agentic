"use client";
import "../../staffing/staffing.css";
import type { components } from "@doxa/api-client";
import { X } from "lucide-react";
import { useState } from "react";
import { saveExpertise } from "../actions";
import { weekdays } from "../format";

type Expertise = components["schemas"]["Expertise"];
type Hours = components["schemas"]["WeeklyHours"];

const unavailable = "Doxa is unavailable. Try again shortly.";
const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** Skills the coordinator matches to essential skills, and weekly hours. */
export default function ExpertiseForm({ initial }: { initial: Expertise }) {
  const [skills, setSkills] = useState(initial.skills);
  const [draft, setDraft] = useState("");
  const [hours, setHours] = useState<Hours[]>(initial.availability);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const add = () => {
    const skill = draft.trim();
    if (!skill) return;
    if (!skills.some((s) => same(s, skill))) setSkills([...skills, skill]);
    setDraft("");
  };
  const change = (n: number, patch: Partial<Hours>) =>
    setHours(hours.map((h, i) => (i === n ? { ...h, ...patch } : h)));
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(undefined);
    const result = await saveExpertise({ skills, availability: hours }).catch(
      () => ({ data: undefined, error: unavailable }),
    );
    setBusy(false);
    if (!result.data)
      return setMessage({ ok: false, text: result.error ?? unavailable });
    setSkills(result.data.skills);
    setHours(result.data.availability);
    setMessage({ ok: true, text: "Saved." });
  }
  return (
    <form className="expertise-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>Skills you can assess</legend>
        <p className="text-sm text-(--muted)">
          The coordinator can invite you only for these skills. Use the spelling
          of the job profile.
        </p>
        <ul className="expertise-skills" aria-label="Your skills">
          {skills.map((skill) => (
            <li key={skill}>
              {skill}
              <button
                type="button"
                aria-label={`Remove ${skill}`}
                onClick={() => setSkills(skills.filter((s) => s !== skill))}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
        <div className="expertise-row">
          <label>
            Add a skill
            <input
              list="expertise-suggestions"
              maxLength={80}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
            />
          </label>
          <button type="button" className="secondary" onClick={add}>
            Add
          </button>
          <datalist id="expertise-suggestions">
            {initial.suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Weekly availability, Algiers time</legend>
        {hours.map((h, n) => (
          <div key={n} className="expertise-row">
            <label>
              Day
              <select
                value={h.weekday}
                onChange={(e) => change(n, { weekday: Number(e.target.value) })}
              >
                {weekdays.map((d, i) => (
                  <option key={d} value={i + 1}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label>
              From
              <input
                type="time"
                value={h.starts}
                onChange={(e) => change(n, { starts: e.target.value })}
                required
              />
            </label>
            <label>
              To
              <input
                type="time"
                value={h.ends}
                onChange={(e) => change(n, { ends: e.target.value })}
                required
              />
            </label>
            <button
              type="button"
              className="secondary"
              aria-label={`Remove hours ${n + 1}`}
              onClick={() => setHours(hours.filter((_, i) => i !== n))}
            >
              Remove
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              setHours([
                ...hours,
                { weekday: 1, starts: "09:00", ends: "12:00" },
              ])
            }
          >
            Add hours
          </button>
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button className="request-action" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        {message && (
          <p role={message.ok ? "status" : "alert"} className="text-sm">
            {message.text}
          </p>
        )}
      </div>
    </form>
  );
}
