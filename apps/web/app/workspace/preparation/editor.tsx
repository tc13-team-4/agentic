"use client";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { invalidateInbox } from "../inbox/use-inbox";
import { useState, useRef } from "react";
import { useForm, FormProvider, useWatch } from "react-hook-form";
import { ArrowLeft, Eye, Save } from "lucide-react";
import { Review } from "../staffing/review";
import { Grid, Criteria } from "../staffing/grid";
import { type StaffingRequest } from "../staffing/schema";
import { preparationRequest, type Package } from "./store";
import { PostingEditor, PostingPreview, Sites, startPosting } from "./posting";
import { VersionCompare } from "./compare";
import { LaunchStatus, LaunchVersions } from "./launch";
import "../staffing/staffing.css";

function progress(version: number, submitted: boolean) {
  return submitted ? "Submitted" : version ? "In progress" : "Not started";
}

export default function Preparation({
  initial,
  id,
  role,
}: {
  initial: Package;
  id: string;
  role: "manager" | "hr" | "recruiter";
}) {
  const [data, setData] = useState(initial);
  const r = data.approved;
  const form = useForm<StaffingRequest>({
    defaultValues: { ...r, criteria: data.rubric ?? r.criteria },
  });
  const criteria = useWatch({ control: form.control, name: "criteria" });
  const [posting, setPosting] = useState(() => data.posting ?? startPosting(r));
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const manager = role === "manager";
  const submitted = manager ? data.rubric_submitted : data.posting_submitted;
  const claimed =
    role === "recruiter" && data.posting_version > 0 && !data.posting;
  const editable = role !== "hr" && !submitted && !claimed;
  const [postingDirty, setPostingDirty] = useState(false);
  useUnsavedWarning(
    editable && (manager ? form.formState.isDirty : postingDirty),
  );
  const title = manager
    ? "Evaluation rubric"
    : role === "hr"
      ? "Preparation"
      : "Job posting";
  async function save(submit: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await preparationRequest(
        id,
        manager
          ? { version: data.rubric_version, rubric: criteria, submit }
          : { version: data.posting_version, posting, submit },
      );
      if (result.data) {
        setData(result.data);
        setPostingDirty(false);
        if (submit) invalidateInbox();
        setSaved(!submit);
        form.reset(form.getValues());
      } else setError(result.error ?? "Could not save your work.");
    } catch {
      setError("Doxa is unavailable. Try again shortly.");
    } finally {
      setBusy(false);
      dialog.current?.close();
    }
  }
  return (
    <div className="request mx-auto max-w-[840px] space-y-5 px-5 py-6 wrap-anywhere sm:px-9 sm:py-8">
      <div>
        <a className="quiet mb-3" href="/workspace">
          <ArrowLeft size={16} />
          Back to workspace
        </a>
        <p className="mb-1 text-sm font-medium text-(--accent)">
          {title}
          {preview && editable ? " preview" : ""}
        </p>
        <h1>{r.jobTitle}</h1>
        <p className="mt-1 text-sm text-(--muted)">
          {r.department} · {data.manager} · Approved revision {data.revision}
        </p>
        <Sites request={r} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 border-y border-(--line) py-3 text-sm text-(--muted)">
        <span>
          Posting · {progress(data.posting_version, data.posting_submitted)}
        </span>
        <span>
          Rubric · {progress(data.rubric_version, data.rubric_submitted)}
        </span>
        {data.stage === "review" && (
          <strong className="text-(--accent)">Ready for HR review</strong>
        )}
      </div>
      <LaunchStatus
        data={data}
        id={id}
        role={role}
        update={(next) => {
          setData(next);
          setPreview(false);
        }}
      />
      <details className="border-b border-(--line) pb-4">
        <summary className="cursor-pointer text-sm font-medium">
          Approved request · Read only
        </summary>
        <Review request={r} />
      </details>
      {role === "hr" ? (
        !data.stage && (
          <>
            {data.posting ? (
              <PostingPreview posting={data.posting} request={r} />
            ) : (
              <p>Awaiting posting submission.</p>
            )}
            {data.rubric ? (
              <>
                <h2 className="font-semibold">Evaluation rubric</h2>
                <Criteria rows={data.rubric} />
              </>
            ) : (
              <p>Awaiting rubric submission.</p>
            )}
          </>
        )
      ) : claimed ? (
        <p>Another recruiter owns this posting.</p>
      ) : (
        <>
          {submitted && (!data.stage || data.stage === "review") && (
            <p role="status" className="text-sm font-medium text-(--accent)">
              Submitted for HR review
            </p>
          )}
          <fieldset disabled={busy} className="min-w-0">
            {manager ? (
              <section className="space-y-4">
                <div className="space-y-1 text-sm">
                  <h2 className="mb-2 text-base font-semibold">
                    Approved skills
                  </h2>
                  <p>Essential · {r.essential.join(", ")}</p>
                  {r.preferred.length > 0 && (
                    <p>Preferred · {r.preferred.join(", ")}</p>
                  )}
                  {r.trainable.length > 0 && (
                    <p className="text-(--muted)">
                      Trainable · {r.trainable.join(", ")} (excluded)
                    </p>
                  )}
                </div>
                {preview || submitted ? (
                  <>
                    <Criteria rows={criteria} />
                    {!criteria.length && <p>No criteria added.</p>}
                  </>
                ) : (
                  <FormProvider {...form}>
                    <Grid finalizing />
                  </FormProvider>
                )}
              </section>
            ) : preview || submitted ? (
              <PostingPreview posting={posting} request={r} />
            ) : (
              <PostingEditor
                posting={posting}
                change={(p) => {
                  setSaved(false);
                  setPostingDirty(true);
                  setPosting(p);
                }}
              />
            )}
          </fieldset>
          {editable && (
            <footer className="space-y-3 border-t border-(--line) pt-4">
              {error && <p role="alert">{error}</p>}
              <div className="flex flex-wrap items-center justify-end gap-3">
                <span role="status" className="mr-auto text-sm text-(--muted)">
                  {busy
                    ? "Saving…"
                    : saved && !form.formState.isDirty
                      ? "Draft saved"
                      : ""}
                </span>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => save(false)}
                >
                  <Save size={16} />
                  Save draft
                </button>
                {preview ? (
                  <>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => setPreview(false)}
                    >
                      Edit
                    </button>
                    <button
                      className="request-action"
                      disabled={busy}
                      onClick={() => dialog.current?.showModal()}
                    >
                      Submit for HR review
                    </button>
                  </>
                ) : (
                  <button
                    className="request-action"
                    disabled={busy}
                    onClick={() => {
                      setPreview(true);
                      window.scrollTo(0, 0);
                    }}
                  >
                    <Eye size={16} />
                    Preview
                  </button>
                )}
              </div>
            </footer>
          )}
          <dialog
            className="decision"
            ref={dialog}
            aria-labelledby="submit-title"
            onCancel={(e) => {
              if (busy) e.preventDefault();
            }}
          >
            <h2 id="submit-title">Submit {title.toLowerCase()}?</h2>
            <p className="my-3 text-sm text-(--muted)">
              HR will see this version and editing will close. Nothing will be
              published.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              <button
                className="request-action"
                disabled={busy}
                onClick={() => save(true)}
              >
                Confirm submission
              </button>
            </div>
          </dialog>
        </>
      )}
      <VersionCompare versions={data.versions} />
      <LaunchVersions
        versions={data.versions}
        request={r}
        review={role === "hr"}
      />
    </div>
  );
}
