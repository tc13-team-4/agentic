import type { components } from "@doxa/api-client";
import { useRef, useState } from "react";
import { Check, Pencil, Undo2 } from "lucide-react";
import { invalidateInbox } from "../inbox/use-inbox";
import { Criteria } from "../staffing/grid";
import { Time } from "../staffing/history";
import type { StaffingRequest } from "../staffing/schema";
import { launchRequest, type LaunchAction, type Package } from "./store";
import { PostingPreview } from "./posting";

type Version = components["schemas"]["LaunchVersion"];
type Part = components["schemas"]["Part"];
type Channel = components["schemas"]["Channel"];
type Kind = "approve" | "return" | "revise" | "activate";

const authors: Record<Part, string> = {
  posting: "Posting and sourcing strategy",
  rubric: "Evaluation rubric",
};

function outcome(v: Version) {
  if (v.launch) return "Approved and used";
  return v.decision
    ? { approved: "Approved", returned: "Returned for edits" }[
        v.decision.outcome
      ]
    : "Awaiting HR review";
}

/** Shows where the latest version stands and the one action this role can take. */
export function LaunchStatus({
  data,
  id,
  role,
  update,
}: {
  data: Package;
  id: string;
  role: "manager" | "hr" | "recruiter";
  update: (data: Package) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>("approve");
  const [reason, setReason] = useState("");
  const [parts, setParts] = useState<Part[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = data.versions[0];
  if (!latest) return null;
  const { revision } = latest;
  const { stage, campaign } = data;
  const decided = stage !== "review";
  const mine =
    role === "recruiter"
      ? !!latest.posting && data.posting_submitted
      : role === "manager" && !!latest.rubric && data.rubric_submitted;
  const part = role === "manager" ? "rubric" : "posting";
  const waiting = [
    !data.posting_submitted && "posting",
    !data.rubric_submitted && "rubric",
  ]
    .filter(Boolean)
    .join(" and ");
  const summary = {
    review: `Version ${revision} is awaiting HR review.`,
    returned: `HR returned version ${revision}. Waiting for the revised ${waiting}.`,
    revising: `Version ${revision} was approved. The ${waiting} reopened and needs a new approval.`,
    approved: campaign
      ? `Version ${revision} is approved. The recruiter can apply it to the campaign.`
      : `Version ${revision} is approved. The recruiter can activate the campaign.`,
    active: `Version ${revision} is approved and in use.`,
    closed: "The campaign is closed without a hire.",
  }[stage ?? "review"];

  function begin(next: Kind) {
    setKind(next);
    setReason("");
    setParts([]);
    setChannels([]);
    setError("");
    dialog.current?.showModal();
  }
  const actions: Record<Kind, LaunchAction> = {
    approve: { review: { revision, outcome: "approved", reason } },
    return: { review: { revision, outcome: "returned", parts, reason } },
    revise: { revise: { revision, reason } },
    activate: { launch: { revision, channels } },
  };
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await launchRequest(id, actions[kind]).catch(() => ({
      data: undefined,
      error: "Doxa is unavailable. Try again shortly.",
    }));
    setBusy(false);
    if (!result.data) return setError(result.error ?? "Try again shortly.");
    dialog.current?.close();
    update(result.data);
    invalidateInbox();
    window.scrollTo(0, 0);
  }
  const copy = {
    approve: {
      title: `Approve version ${revision}?`,
      note: "This covers the posting, sourcing strategy and rubric exactly as shown. Later edits need a new approval.",
      button: "Confirm approval",
    },
    return: {
      title: `Return version ${revision} for edits?`,
      note: "Choose what needs changes. The authors will see your reason, and this version stays on record.",
      button: "Confirm return",
    },
    revise: {
      title: `Revise the ${part}?`,
      note: `Your edits become a new version that HR must approve. Version ${revision} stays on record${campaign ? `, and the campaign keeps version ${campaign.profile_version} until then` : ""}.`,
      button: "Reopen for edits",
    },
    activate: {
      title: campaign
        ? `Apply version ${revision}?`
        : `Activate the campaign with version ${revision}?`,
      note: "Select the approved channels you used. Doxa records your choice and does not post anything.",
      button: campaign ? "Confirm version" : "Confirm activation",
    },
  }[kind];
  const ready =
    kind === "activate"
      ? channels.length > 0
      : reason.trim() && (kind !== "return" || parts.length > 0);
  const toggle = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter((i) => i !== item) : [...list, item];
  const strategy = latest.posting?.channels ?? [];
  return (
    <section aria-label="Launch" className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div role="status" className="mr-auto min-w-[min(260px,100%)] flex-1">
          <strong className="block font-medium">{summary}</strong>
          {campaign && (
            <span className="text-(--muted)">
              Campaign {campaign.reference} ·{" "}
              {stage === "closed" ? "Closed on" : "Active on"} version{" "}
              {campaign.profile_version}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
          {role === "hr" && !decided && (
            <>
              <button className="secondary" onClick={() => begin("return")}>
                <Undo2 size={16} />
                Return for edits
              </button>
              <button
                className="request-action"
                onClick={() => begin("approve")}
              >
                <Check size={16} />
                Approve version {revision}
              </button>
            </>
          )}
          {mine && decided && stage !== "closed" && (
            <button className="secondary" onClick={() => begin("revise")}>
              <Pencil size={16} />
              Revise {part}
            </button>
          )}
          {mine && role === "recruiter" && stage === "approved" && (
            <button
              className="request-action"
              onClick={() => begin("activate")}
            >
              <Check size={16} />
              {campaign ? "Apply version " + revision : "Activate campaign"}
            </button>
          )}
        </div>
      </div>
      {stage === "returned" && latest.decision && (
        <div className="notice whitespace-pre-wrap wrap-anywhere">
          {latest.decision.author}: {latest.decision.reason}
        </div>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="launch-title"
        className="decision"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id="launch-title">{copy.title}</h2>
        <p className="my-3 text-sm text-(--muted)">{copy.note}</p>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {kind === "return" &&
            (Object.keys(authors) as Part[]).map((p) => (
              <label key={p} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-(--accent)"
                  checked={parts.includes(p)}
                  onChange={() => setParts(toggle(parts, p))}
                />
                {authors[p]}
              </label>
            ))}
          {kind === "activate" ? (
            strategy.map(({ channel }) => (
              <label key={channel} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-(--accent)"
                  checked={channels.includes(channel)}
                  onChange={() => setChannels(toggle(channels, channel))}
                />
                {channel}
              </label>
            ))
          ) : (
            <label className="block">
              Reason
              <textarea
                className="review-note"
                rows={4}
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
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
            disabled={busy || !ready}
            onClick={confirm}
          >
            {busy ? "Saving…" : copy.button}
          </button>
        </div>
      </dialog>
    </section>
  );
}

function Entry({
  title,
  author,
  at,
  children,
}: {
  title: string;
  author: string;
  at: string;
  children?: React.ReactNode;
}) {
  return (
    <li>
      <strong className="font-medium">{title}</strong>
      <span className="text-(--muted)">
        {" "}
        · {author} · <Time value={at} />
      </span>
      {children && <p className="whitespace-pre-wrap">{children}</p>}
    </li>
  );
}

/** Every submitted version with its people, dates, reasons and original contents. */
export function LaunchVersions({
  versions,
  request,
  review,
}: {
  versions: Version[];
  request: StaffingRequest;
  /** Opens the latest version, which HR decides on. */
  review: boolean;
}) {
  if (!versions.length) return null;
  return (
    <section aria-labelledby="versions" className="text-sm">
      <h2 id="versions" className="mb-2 text-base font-semibold">
        Versions
      </h2>
      <div className="divide-y divide-(--line) border-y border-(--line)">
        {versions.map((v, i) => (
          <details key={v.revision} open={review && !i}>
            <summary className="cursor-pointer py-3 font-medium">
              Version {v.revision} · {outcome(v)}
            </summary>
            <div className="space-y-5 pb-6">
              <ul className="space-y-2">
                <Entry
                  title="Posting submitted"
                  author={v.posting_author}
                  at={v.posting_submitted_at}
                />
                <Entry
                  title="Rubric submitted"
                  author={v.rubric_author}
                  at={v.rubric_submitted_at}
                />
                {v.decision && (
                  <Entry
                    title={
                      v.decision.outcome === "approved"
                        ? "Approved"
                        : `Returned the ${v.decision.parts.join(" and ")}`
                    }
                    author={v.decision.author}
                    at={v.decision.at}
                  >
                    {v.decision.reason}
                  </Entry>
                )}
                {v.launch && (
                  <Entry
                    title="Campaign activated on this version"
                    author={v.launch.author}
                    at={v.launch.at}
                  >
                    {v.launch.channels &&
                      "Channels used: " + v.launch.channels.join(", ")}
                  </Entry>
                )}
                {v.revisions.map((r) => (
                  <Entry
                    key={r.part}
                    title={`Reopened the ${r.part}`}
                    author={r.author}
                    at={r.at}
                  >
                    {r.reason}
                  </Entry>
                ))}
              </ul>
              {v.posting && (
                <PostingPreview posting={v.posting} request={request} />
              )}
              {v.rubric && (
                <div className="space-y-3">
                  <h3 className="font-semibold">Evaluation rubric</h3>
                  <Criteria rows={v.rubric} />
                </div>
              )}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
