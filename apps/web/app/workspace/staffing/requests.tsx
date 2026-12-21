"use client";
import "./staffing.css";

import { ProposalProvider, type Batch } from "./suggestions";
import { fillStated, topics, type Facts, type Proposal } from "./guide";
import { Assistant } from "./assistant";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "@doxa/ui";
import {
  Plus,
  ArrowLeft,
  ArrowRight,
  Eye,
  Check,
  CircleDashed,
  Send,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { TrackerControls, trackedRequests } from "./tracker";
import { useEffectEvent, useEffect, useRef, useState } from "react";
import {
  FormProvider,
  useForm,
  useWatch,
  type FieldPath,
} from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { roles } from "../../roles";
import { emptyLocation, requestSchema, type StaffingRequest } from "./schema";
import { steps, checklist } from "./steps";
import { History } from "./history";
import { Review } from "./review";
import { useChat } from "../assistant/provider";
import { attempt, RecordList, RecordView } from "./records";
import {
  loadRequest,
  saveDraft,
  submitDraft,
  type Result,
  type StaffingRecord,
  type StaffingSummary,
} from "./store";

type Saved = {
  history?: StaffingRecord["history"];
  reply?: string;
  id: string;
  version: number;
  content: string;
};
type Notice = Omit<Result, "record"> & { content: string };

/** Fixed key order lets saved and current entries be compared as text. */
function serialize(r: StaffingRequest) {
  return JSON.stringify([
    r.jobTitle,
    r.department,
    r.justification,
    r.targetDate,
    r.vacancies.map(({ location, count }) => [location, count]),
    r.responsibilities,
    r.essential,
    r.preferred,
    r.trainable,
    r.criteria.map((c) => [c.skill, c.criterion, c.method, c.anchors]),
  ]);
}

const labels = [...steps.map((step) => step.title), "Review"];

export default function Requests({
  connected,
  department,
  initial,
  open,
  setOpen,
  record,
  setRecord,
}: {
  connected: boolean;
  department: string;
  /** Null when loading failed. Omitted in the standalone preview. */
  initial?: StaffingSummary[] | null;
  open: boolean;
  setOpen: (value: boolean) => void;
  /** The submitted request being read. The form takes priority when open. */
  record: StaffingRecord | null;
  setRecord: (value: StaffingRecord | null) => void;
}) {
  const [chat, setChat] = useState(false);
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);

  const heading = useRef<HTMLHeadingElement>(null);
  const { title, empty, note } = roles.manager;
  const blank: StaffingRequest = {
    jobTitle: "",
    department,
    justification: "",
    targetDate: "",
    vacancies: [emptyLocation],
    responsibilities: [],
    essential: [],
    criteria: [],
    preferred: [],
    trainable: [],
  };
  const form = useForm<StaffingRequest>({
    resolver: zodResolver(requestSchema),
    defaultValues: blank,
  });
  const persisted = initial !== undefined;
  const [records, setRecords] = useState(initial ?? []);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [reply, setReply] = useState("");
  const question = saved?.history?.[0];
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<"load" | "save" | "submit" | null>(null);
  const request = useWatch({ control: form.control }) as StaffingRequest;
  useEffect(() => {
    if (open || saved?.id) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [step, open, saved?.id]);
  const content = serialize(request);
  const unsaved =
    reply !== (saved?.reply ?? "") ||
    content !== (saved?.content ?? serialize(blank));
  const unfinished = persisted ? unsaved : form.formState.isDirty || step > 0;
  useEffect(() => {
    if (!persisted || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [persisted, unsaved]);

  const {
    open: assistantOpen,
    setOpen: setAssistantOpen,
    setEditing: setEditingDraft,
    onSaved,
    onFill,
  } = useChat();
  const editingDraft = unsaved && saved?.version ? saved.id : null;
  useEffect(() => {
    setEditingDraft(editingDraft);
    return () => setEditingDraft(null);
  }, [editingDraft, setEditingDraft]);
  const applySaved = useEffectEvent((record: StaffingRecord) => {
    remember(record);
    if (record.id !== saved?.id) return;
    // Edits made in the meantime stay, and the manager decides what to keep.
    if (unsaved) return setNotice({ conflict: true, content });
    form.reset(record.content);
    setSaved({
      id: record.id,
      version: record.version,
      content: serialize(record.content),
    });
    setNotice(null);
  });
  useEffect(() => onSaved((record) => applySaved(record)), [onSaved]);

  const [batch, setBatch] = useState<Batch | null>(null);
  /** Set after the assistant filled the form. Holds what differs from it. */
  const [filled, setFilled] = useState<Proposal[] | null>(null);
  const applyFacts = useEffectEvent((facts: Facts) => {
    if (busy || editingDraft) return false;
    // A saved draft without edits closes and stays as it is.
    if (!unsaved) start(blank, null);
    const before = unsaved ? request : blank;
    const { next, kept } = fillStated(before, blank, facts);
    for (const field of Object.keys(facts) as (keyof Facts)[])
      if (next[field] !== before[field])
        form.setValue(field, next[field], { shouldDirty: true });
    setBatch(kept.length ? { base: next, items: kept } : null);
    setFilled(kept);
    setNotice(null);
    setRecord(null);
    go(0);
    setOpen(true);
    return true;
  });
  useEffect(() => onFill((facts) => applyFacts(facts)), [onFill]);

  function start(content: StaffingRequest, saved: Saved | null) {
    setBatch(null);
    setFilled(null);
    form.reset(content);
    setSaved(saved);
    setReply(saved?.reply ?? "");
    setNotice(null);
    setRecord(null);
    const field = saved?.history?.[0]?.field;
    setStep(
      field
        ? steps.findIndex((step) => step.fields.some((f) => f === field))
        : 0,
    );
    setEditing(false);
  }
  function remember({ content, ...record }: StaffingRecord) {
    setRecords((records) => [
      {
        ...record,
        job_title: content.jobTitle,
        vacancies: content.vacancies,
        target_date: content.targetDate,
        department: content.department,
      },
      ...records.filter(({ id }) => id !== record.id),
    ]);
  }
  const [filter, setFilter] = useState("");
  const [order, setOrder] = useState("priority");
  const params = useSearchParams();
  const selected = persisted && !open ? params.get("request") : null;
  const [failure, setFailure] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const editable = (r: StaffingRecord) =>
    r.status === "draft" || r.status === "clarification";

  function show(record: StaffingRecord) {
    remember(record);
    if (editable(record))
      start(record.content, {
        id: record.id,
        version: record.version,
        history: record.history,
        reply: record.reply ?? "",
        content: serialize(record.content),
      });
    else {
      if (!unsaved || record.id === saved?.id) start(blank, null);
      setRecord(record);
    }
  }

  const receive = useEffectEvent((id: string, result: Result) => {
    if (!result.record)
      return setFailure({
        id,
        message: result.error ?? "Request unavailable.",
      });
    if (unsaved && editable(result.record))
      return setFailure({
        id,
        message: "Save or discard your changes before opening another draft.",
      });
    setFailure(null);
    show(result.record);
  });
  useEffect(() => {
    if (
      selected === null ||
      selected === record?.id ||
      selected === saved?.id ||
      busy ||
      !z.uuid().safeParse(selected).success
    )
      return;
    let cancelled = false;
    void attempt(loadRequest(selected)).then((result) => {
      if (!cancelled) receive(selected, result);
    });
    return () => {
      cancelled = true;
    };
  }, [selected, record?.id, saved?.id, busy]);

  function select(id: string, replace = false) {
    const href = "/workspace?request=" + encodeURIComponent(id);
    if (replace) window.history.replaceState(null, "", href);
    else window.history.pushState(null, "", href);
    window.scrollTo(0, 0);
  }
  async function load(id: string) {
    setBusy("load");
    const { record, error } = await attempt(loadRequest(id));
    setBusy(null);
    if (!record) return setNotice({ error, content });
    show(record);
    select(id, true);
  }
  async function save(submit: boolean, copy = false) {
    const values = form.getValues();
    const content = serialize(values);
    const id = (!copy && saved?.id) || crypto.randomUUID();
    const version = copy ? 0 : (saved?.version ?? 0);
    // Keep the ID if the response is lost, so a retry reaches the same draft.
    if (id !== saved?.id) {
      if (copy) select(id, true);
      setSaved({ id, version, content: "" });
    }
    setBusy(submit ? "submit" : "save");
    setFilled(null);
    setNotice(null);
    let result: Result = {};
    let current = version;
    if (!version || unsaved) {
      result = await attempt(
        saveDraft(id, version, values, {
          reply: question && !copy ? reply : undefined,
        }),
      );
      if (result.record) {
        current = result.record.version;
        remember(result.record);
        if (saved?.id !== id || !selected) select(id, true);
        setSaved({
          id,
          version: current,
          content,
          history: saved?.history,
          reply,
        });
      }
    }
    if (submit && !result.error && !result.conflict) {
      result = await attempt(submitDraft(id, current));
      if (result.record) {
        remember(result.record);
        start(blank, null);
        setRecord(result.record);
        select(id, true);
      }
    }
    setBusy(null);
    const { record, ...problem } = result;
    if (!record && Object.keys(problem).length)
      setNotice({ ...problem, content });
    const issues = result.issues ?? [];
    const fields = issues.map(({ path }) => path.split(".")[0]);
    for (const { path, message } of issues)
      form.setError(path as FieldPath<StaffingRequest>, { message });
    const first = steps.findIndex((step) =>
      step.fields.some((field) => fields.includes(field)),
    );
    if (first >= 0) go(first, true);
  }

  if (selected !== null && record?.id === selected)
    return (
      <RecordView
        manager
        record={record}
        close={() => {
          setRecord(null);
          setOpen(false);
        }}
      />
    );
  if (selected !== null && saved?.id !== selected && !busy)
    return (
      <div className="work">
        <button className="quiet mb-4" onClick={() => setOpen(false)}>
          <ArrowLeft size={16} /> Back to requests
        </button>
        {!z.uuid().safeParse(selected).success ? (
          <p role="alert">This request is not available.</p>
        ) : failure?.id === selected ? (
          <p role="alert">{failure.message}</p>
        ) : (
          <p role="status">Opening request…</p>
        )}
      </div>
    );
  if (!open && selected === null)
    return (
      <div className="work">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--line) pb-6">
          <h1>{title}</h1>
          <button
            className="request-action"
            disabled={!!busy}
            onClick={() => {
              if (!unfinished) start(blank, null);
              setRecord(null);
              setOpen(true);
            }}
          >
            {unfinished ? (
              <>
                {persisted ? "Resume request" : "Resume preview"}
                <ArrowRight size={17} />
              </>
            ) : (
              <>
                <Plus size={17} />
                New request
              </>
            )}
          </button>
        </div>
        {initial === null && (
          <p role="alert" className="mt-4 text-sm">
            Your earlier requests could not be loaded. Refresh to try again.
          </p>
        )}
        {notice?.error && (
          <p role="alert" className="mt-4 text-sm">
            {notice.error}
          </p>
        )}
        {persisted && unfinished && (
          <div className="notice mt-4 flex flex-wrap items-center justify-between gap-3">
            <span>
              {request.jobTitle.trim() || "Your request"} has unsaved changes.
              Save or discard them before opening another draft.
            </span>
            <button
              className="quiet"
              disabled={!!busy}
              onClick={() => start(blank, null)}
            >
              Discard changes
            </button>
          </div>
        )}
        {records.length ? (
          <div className="tracker">
            <TrackerControls
              filter={filter}
              order={order}
              setFilter={setFilter}
              setOrder={setOrder}
            />
            {filter && !records.some((r) => r.status === filter) ? (
              <p className="mt-6 text-sm">
                No matching requests.{" "}
                <button className="quiet" onClick={() => setFilter("")}>
                  Show all
                </button>
              </p>
            ) : (
              <>
                <div className="staff-row tracker-head" aria-hidden="true">
                  <span>Request</span>
                  <span>Vacancies</span>
                  <span>Revision</span>
                  <span>Status & next step</span>
                </div>
                <RecordList
                  manager
                  records={trackedRequests(records, filter, order)}
                  disabled={(record) =>
                    !!busy ||
                    (unfinished &&
                      (record.status === "draft" ||
                        record.status === "clarification"))
                  }
                  open={(id) => {
                    if (!unsaved && saved?.id === id) start(blank, null);
                    setRecord(null);
                    setFailure(null);
                    select(id);
                  }}
                />
              </>
            )}
          </div>
        ) : unfinished && !persisted ? (
          <EmptyState title="Unfinished preview">
            Your entries are available in this tab until you refresh or leave
            the page.
          </EmptyState>
        ) : (
          initial !== null &&
          !unfinished && <EmptyState title={empty}>{note}</EmptyState>
        )}
      </div>
    );

  const current = steps[step];
  const guideOpen = chat && !assistantOpen;
  const grid = current?.id === "grid";
  const differing = batch?.items.filter((item) => filled?.includes(item)) ?? [];
  const gaps = checklist(request).map((check) => check.messages);
  function go(index: number, edit = false) {
    setStep(index);
    setEditing(edit);
  }
  return (
    <FormProvider {...form}>
      <ProposalProvider r={request} batch={batch} setBatch={setBatch}>
        <div className="request-shell" inert={busy === "submit"}>
          <div className="request mx-auto max-w-[800px] px-5 py-6 sm:px-9 sm:py-8">
            <div className="flex items-center justify-between gap-3">
              <h1>
                {saved?.version ? "Staffing request" : "New staffing request"}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-md bg-(--badge) px-2 py-1 text-xs font-medium text-(--accent)">
                {persisted ? (
                  <span aria-live="polite">
                    {busy === "save"
                      ? "Saving…"
                      : busy === "submit"
                        ? "Submitting…"
                        : unsaved
                          ? "Unsaved changes"
                          : saved?.version
                            ? "Draft saved"
                            : "New draft"}
                  </span>
                ) : (
                  <>
                    <Eye size={14} />
                    Preview
                  </>
                )}
              </span>
            </div>
            {question && (
              <>
                <History
                  entry={question}
                  draft={step === steps.length ? request : undefined}
                />
                {saved?.history && saved.history.length > 1 && (
                  <details className="mb-4 text-sm">
                    <summary className="cursor-pointer">
                      Earlier clarifications
                    </summary>
                    {saved.history.slice(1).map((entry) => (
                      <History entry={entry} key={entry.revision} />
                    ))}
                  </details>
                )}
                <p className="mb-2 text-sm">
                  Your request is active. Review your changes and reply before
                  resubmitting.
                </p>
                <label className="text-sm font-medium">
                  Reply to HR
                  <textarea
                    className="review-note"
                    rows={2}
                    maxLength={2000}
                    placeholder="Explain your changes"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                </label>
              </>
            )}
            <div className="request-steps">
              {labels.map((label, i) => {
                const complete = gaps[i]?.length === 0;
                return (
                  <button
                    key={label}
                    aria-label={label}
                    aria-current={i === step ? "step" : undefined}
                    onClick={() => go(i)}
                  >
                    {complete ? (
                      <Check size={16} />
                    ) : i < step && gaps[i]?.length ? (
                      <CircleDashed size={16} />
                    ) : (
                      <span>{i + 1}</span>
                    )}
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="mb-5 flex items-center justify-between gap-2">
              <h2 ref={heading} tabIndex={-1} className="focus:outline-none">
                {current?.title ?? "Review request"}
              </h2>
              <button
                className="secondary"
                aria-expanded={guideOpen}
                onClick={() => {
                  setChat(!guideOpen);
                  // Only one of the two panels fits beside the form.
                  setAssistantOpen(false);
                }}
              >
                <MessagesSquare size={16} color="var(--accent)" />
                {guideOpen
                  ? "Hide chat"
                  : grid
                    ? "Build with Doxa"
                    : "Ask Doxa"}
              </button>
            </div>
            {filled && (
              <div role="status" className="notice mb-5">
                <p>
                  Your stated details are in the form. Nothing is saved until
                  you choose Save draft.
                </p>
                {differing.length > 0 && (
                  <p>
                    Your own entries stay where they differ:{" "}
                    {[...new Set(differing.map((p) => topics[p.field]))].join(
                      ", ",
                    )}
                    . Accept or dismiss the suggestion beside each one.
                  </p>
                )}
              </div>
            )}
            {notice && (!notice.issues || notice.content === content) && (
              <div role="alert" className="notice mb-5">
                {notice.issues ? (
                  <>
                    <p>
                      Your draft is saved, but it was not sent to HR. Correct
                      these entries and submit again.
                    </p>
                    <ul>
                      {notice.issues.map(({ path, message }) => (
                        <li key={path}>{message}</li>
                      ))}
                    </ul>
                  </>
                ) : notice.conflict ? (
                  <>
                    <p>
                      This request changed in another tab or through the
                      assistant. Your entries here have not been saved.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3">
                      <button
                        className="secondary"
                        disabled={!!busy}
                        hidden={!!question}
                        onClick={() => save(false, true)}
                      >
                        Save as a new draft
                      </button>
                      <button
                        className="quiet"
                        disabled={!!busy}
                        onClick={() => saved && load(saved.id)}
                      >
                        Discard and load the latest
                      </button>
                    </div>
                  </>
                ) : (
                  <p>{notice.error} Your entries are still here.</p>
                )}
              </div>
            )}
            <form
              noValidate
              className="grid gap-5"
              onChange={() => {
                if (
                  current?.fields.some(
                    (name) => form.getFieldState(name).invalid,
                  )
                )
                  void form.trigger(current.fields);
              }}
              onSubmit={async (event) => {
                event.preventDefault();
                if (
                  current &&
                  (grid ||
                    editing ||
                    (await form.trigger(current.fields, { shouldFocus: true })))
                )
                  go(editing ? steps.length : step + 1);
              }}
            >
              {current ? (
                <current.Content />
              ) : (
                <Review
                  request={request}
                  edit={(i) => go(i, true)}
                  intro={
                    persisted
                      ? "HR receives a dated copy that you cannot edit after submitting."
                      : "Nothing has been saved or sent to HR."
                  }
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--line) pt-4">
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    if (step) return go(step - 1);
                    setRecord(null);
                    setOpen(false);
                  }}
                >
                  <ArrowLeft size={16} />
                  Back
                </button>
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  {persisted && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={!!busy || (!unsaved && !!saved?.version)}
                      onClick={() => save(false)}
                    >
                      Save draft
                    </button>
                  )}
                  {current ? (
                    <button className="request-action">
                      {editing
                        ? "Return to review"
                        : grid
                          ? "Review request"
                          : "Continue"}
                      <ArrowRight size={16} />
                    </button>
                  ) : (
                    persisted && (
                      <button
                        type="button"
                        className="request-action"
                        disabled={!!busy || (!!question && !reply.trim())}
                        onClick={() => save(true)}
                      >
                        {question ? "Resubmit to HR" : "Submit to HR"}
                        <Send size={16} />
                      </button>
                    )
                  )}
                </div>
              </div>
            </form>
          </div>
          <Assistant
            connected={connected}
            r={request}
            visible={guideOpen}
            step={step}
            go={go}
            close={() => setChat(false)}
          />
        </div>
      </ProposalProvider>
    </FormProvider>
  );
}
