"use client";
import "../staffing/staffing.css";
import type { components } from "@doxa/api-client";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  confirmForwarding,
  decideScreening,
  previewForwarding,
  type Forwarding,
  type Outcome,
} from "./screening-actions";
import { statusLabels } from "./[id]/labels";

type Application = components["schemas"]["Application"];
type Skip = components["schemas"]["SkipReason"];

// Kept in a plain module so server components can read it too.
export { statusLabels };

const skipLabels: Record<Skip, string> = {
  not_shortlisted: "Not shortlisted",
  already_forwarded: "Already forwarded",
  incomplete: "Incomplete documents",
  not_found: "Not in this campaign",
};

const outcomes: { value: Outcome; label: string }[] = [
  { value: "shortlisted", label: "Shortlist" },
  { value: "deferred", label: "Defer" },
  { value: "rejected", label: "Reject" },
];

const unavailable = "Doxa is unavailable. Try again shortly.";

type Selection = {
  campaign: string;
  enabled: boolean;
  selected: string[];
  toggle: (id: string) => void;
  clear: () => void;
  /** Opens the decision dialog of each application shown with a Decide button. */
  openers: Map<string, (outcome?: Outcome) => void>;
};
const Context = createContext<Selection | null>(null);

/** Holds the rows a recruiter selected. Others see the table without controls. */
export function Screening({
  campaign,
  enabled,
  children,
}: {
  campaign: string;
  enabled: boolean;
  children: React.ReactNode;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [openers] = useState(() => new Map<string, (o?: Outcome) => void>());
  const toggle = (id: string) =>
    setSelected((list) =>
      list.includes(id) ? list.filter((i) => i !== id) : [...list, id],
    );
  return (
    <Context.Provider
      value={{
        campaign,
        enabled,
        selected,
        toggle,
        clear: () => setSelected([]),
        openers,
      }}
    >
      {children}
    </Context.Provider>
  );
}

function useSelection() {
  const value = useContext(Context);
  if (!value) throw new Error("Screening controls need <Screening>");
  return value;
}

export function SelectHeader() {
  return useSelection().enabled ? (
    <th scope="col">
      <span className="sr-only">Select</span>
    </th>
  ) : null;
}

export function SelectCell({ application }: { application: Application }) {
  const { enabled, selected, toggle } = useSelection();
  if (!enabled) return null;
  return (
    <td>
      <input
        type="checkbox"
        className="size-4 accent-(--accent)"
        aria-label={`Select ${application.source_id ?? "application"}`}
        checked={selected.includes(application.id)}
        onChange={() => toggle(application.id)}
      />
    </td>
  );
}

/**
 * Opens the decision dialog of an application, with an outcome chosen, as its
 * Decide button does. Returns false when there is no Decide button for it.
 */
export function useDecision() {
  const { openers } = useSelection();
  return (application: string, outcome?: Outcome) => {
    const open = openers.get(application);
    open?.(outcome);
    return !!open;
  };
}

/** The status, the version it was screened under, and the recruiter's decision. */
export function ScreeningStatus({ application }: { application: Application }) {
  const { enabled, openers } = useSelection();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [outcome, setOutcome] = useState<Outcome>("shortlisted");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = application.source_id ?? "this application";
  const needsReason = outcome !== "deferred";
  const decidable = enabled && application.status !== "forwarded";
  const open = (chosen?: Outcome) => {
    if (dialog.current?.open) return;
    setOutcome(
      chosen && chosen !== application.status ? chosen : "shortlisted",
    );
    setReason("");
    setError("");
    dialog.current?.showModal();
  };
  useEffect(() => {
    if (!decidable) return;
    openers.set(application.id, open);
    return () => {
      if (openers.get(application.id) === open) openers.delete(application.id);
    };
  });
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await decideScreening(
      application.id,
      application.screening_version,
      outcome,
      reason,
    ).catch(() => ({ data: undefined, error: unavailable }));
    setBusy(false);
    if (!result.data) return setError(result.error ?? unavailable);
    dialog.current?.close();
    router.refresh();
  }
  return (
    <>
      <span data-status={application.status}>
        {statusLabels[application.status]}
      </span>
      {application.screened_under != null && (
        <span className="campaign-candidate">
          Screened under V{application.screened_under}
        </span>
      )}
      {decidable && (
        <button
          className="secondary mt-2 block"
          aria-label={`Decide on ${name}`}
          onClick={() => open()}
        >
          Decide
        </button>
      )}
      <dialog
        ref={dialog}
        aria-labelledby={`decide-${application.id}`}
        className="decision"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id={`decide-${application.id}`}>Screening decision for {name}</h2>
        <p className="my-3 text-sm text-(--muted)">
          Received under V{application.profile_version}. Your decision is
          recorded with the campaign&apos;s current profile version and stays on
          record.
        </p>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <legend className="sr-only">Decision</legend>
          {outcomes.map((o) => (
            <label key={o.value} className="flex items-center gap-2">
              <input
                type="radio"
                name={`outcome-${application.id}`}
                className="size-4 accent-(--accent)"
                checked={outcome === o.value}
                disabled={o.value === application.status}
                onChange={() => setOutcome(o.value)}
              />
              {o.label}
            </label>
          ))}
          <label className="block">
            Reason{needsReason ? "" : " (optional)"}
            <textarea
              className="review-note"
              rows={4}
              maxLength={2000}
              required={needsReason}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            className="secondary"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            className="request-action"
            disabled={
              busy ||
              outcome === application.status ||
              (needsReason && !reason.trim())
            }
            onClick={confirm}
          >
            {busy ? "Saving…" : "Record decision"}
          </button>
        </div>
      </dialog>
    </>
  );
}

function Items({
  items,
  skipped,
}: {
  items: Forwarding["eligible"];
  skipped?: boolean;
}) {
  return (
    <ul className="my-2 space-y-1 text-sm">
      {items.map((i) => (
        <li key={i.id}>
          {i.source_id ?? "Unknown record"}
          {skipped && i.skip && (
            <span className="text-(--muted)"> · {skipLabels[i.skip]}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Previews a bulk forward, then forwards only the eligible records. */
export function ForwardBar() {
  const { campaign, enabled, selected, clear } = useSelection();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [plan, setPlan] = useState<Forwarding | null>(null);
  const [done, setDone] = useState<Forwarding | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!enabled) return null;
  async function preview() {
    setBusy(true);
    setError("");
    setPlan(null);
    setDone(null);
    const result = await previewForwarding(campaign, selected).catch(() => ({
      data: undefined,
      error: unavailable,
    }));
    setBusy(false);
    if (result.data) setPlan(result.data);
    else setError(result.error ?? unavailable);
    dialog.current?.showModal();
  }
  async function confirm() {
    if (!plan || busy) return;
    setBusy(true);
    setError("");
    const seen = [...plan.eligible, ...plan.skipped].map((i) => ({
      id: i.id,
      version: i.version ?? 0,
    }));
    const result = await confirmForwarding(campaign, seen).catch(() => ({
      data: undefined,
      error: unavailable,
    }));
    setBusy(false);
    if (!result.data) return setError(result.error ?? unavailable);
    setDone(result.data);
    setPlan(null);
    clear();
    router.refresh();
  }
  const shown = done ?? plan;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <span className="text-sm text-(--muted)" role="status">
        {selected.length} selected
      </span>
      <button
        className="request-action"
        disabled={busy || !selected.length}
        onClick={preview}
      >
        Forward to evaluation…
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="forward-title"
        className="decision"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id="forward-title">
          {done ? "Forwarded to evaluation" : "Forward to evaluation?"}
        </h2>
        {shown && (
          <>
            <p className="my-3 text-sm text-(--muted)">
              {done
                ? `${done.eligible.length} forwarded. Skipped records keep their status.`
                : "Only shortlisted records with complete documents are forwarded. Forwarding records no screening decision."}
            </p>
            <h3 className="font-medium">
              {done ? "Forwarded" : "Will be forwarded"} (
              {shown.eligible.length})
            </h3>
            {shown.eligible.length ? (
              <Items items={shown.eligible} />
            ) : (
              <p className="my-2 text-sm">None of the selected records.</p>
            )}
            {!!shown.skipped.length && (
              <>
                <h3 className="font-medium">
                  Skipped ({shown.skipped.length})
                </h3>
                <Items items={shown.skipped} skipped />
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="mt-3">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            className="secondary"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            {done ? "Close" : "Cancel"}
          </button>
          {!done && (
            <button
              className="request-action"
              disabled={busy || !plan?.eligible.length}
              onClick={confirm}
            >
              {busy ? "Forwarding…" : `Forward ${plan?.eligible.length ?? 0}`}
            </button>
          )}
        </div>
      </dialog>
    </div>
  );
}
