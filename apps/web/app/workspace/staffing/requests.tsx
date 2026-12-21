"use client";

import { EmptyState } from "@doxa/ui";
import { Plus, ArrowLeft, ArrowRight, Eye, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { roles } from "../../roles";
import { emptyLocation, requestSchema, type StaffingRequest } from "./schema";
import { steps } from "./steps";
import { Review } from "./review";

const labels = [...steps.map((step) => step.title), "Review"];

function Progress({ step }: { step: number }) {
  return (
    <ol
      aria-label="Request progress"
      className="my-5 flex items-center max-[970px]:gap-1.5 min-[970px]:my-8 text-sm font-medium"
    >
      {labels.map((label, index) => (
        <li
          key={label}
          aria-current={index === step ? "step" : undefined}
          className={
            "flex items-center gap-2 whitespace-nowrap not-last:flex-1 max-[970px]:flex-1 max-[970px]:h-1 max-[970px]:rounded-full " +
            (index <= step
              ? "text-(--accent) max-[970px]:bg-(--accent)"
              : "text-(--muted) max-[970px]:bg-(--line)")
          }
        >
          <span
            className={
              "max-[970px]:hidden grid size-6 shrink-0 place-items-center rounded-full text-xs " +
              (index === step
                ? "bg-(--accent) text-white"
                : index < step
                  ? "bg-indigo-50"
                  : "border border-[#d4d4dd]")
            }
          >
            {index < step ? <Check size={14} strokeWidth={2.5} /> : index + 1}
          </span>
          <span className="sr-only min-[970px]:not-sr-only">{label}</span>
          {index < labels.length - 1 && (
            <span
              className={
                "max-[970px]:hidden mr-2 h-px flex-1 min-[970px]:mx-3 " +
                (index < step ? "bg-indigo-300" : "bg-(--line)")
              }
            />
          )}
        </li>
      ))}
    </ol>
  );
}

export default function Requests({
  department,
  open,
  setOpen,
}: {
  department: string;
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState<StaffingRequest | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { title, empty, note } = roles.manager;
  const form = useForm<StaffingRequest>({
    resolver: zodResolver(requestSchema),
    defaultValues: {
      jobTitle: "",
      department,
      justification: "",
      targetDate: "",
      vacancies: [emptyLocation],
      responsibilities: "",
      essential: "",
      preferred: "",
      trainable: "",
    },
  });
  useEffect(() => {
    if (open) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [step, open]);
  const unfinished = form.formState.isDirty || step > 0;
  if (!open)
    return (
      <div className="work">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--line) pb-6">
          <h1>{title}</h1>
          <button className="request-action" onClick={() => setOpen(true)}>
            {unfinished ? (
              <>
                Resume preview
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
        {unfinished ? (
          <EmptyState title="Unfinished preview">
            Your entries are available in this tab until you refresh or leave
            the page.
          </EmptyState>
        ) : (
          <EmptyState title={empty}>{note}</EmptyState>
        )}
      </div>
    );

  const current = steps[step];
  const reviewing = preview !== null;
  const showReview = editing || step === steps.length - 1;
  function back() {
    setPreview(null);
    setEditing(false);
    if (step === 0) setOpen(false);
    else setStep(step - 1);
  }
  return (
    <div className="request mx-auto max-w-[800px] px-5 py-6 sm:px-10 sm:py-10">
      <div className="flex items-center justify-between gap-2">
        <h1>New staffing request</h1>
        <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-50 px-2 py-1 text-xs font-medium text-(--accent)">
          <Eye size={15} />
          Preview
        </span>
      </div>
      <Progress step={step} />
      <h2
        ref={heading}
        tabIndex={-1}
        className="flex items-center justify-between focus:outline-none"
      >
        {reviewing ? "Review request" : current.title}
        <span className="text-xs font-normal tracking-normal text-(--muted) min-[970px]:sr-only">
          Step {step + 1} of {labels.length}
        </span>
      </h2>
      <p className="mt-1 mb-6 text-sm">
        {reviewing
          ? "Nothing has been saved or sent to HR."
          : current.description}
      </p>
      <FormProvider {...form}>
        <form
          noValidate
          onChange={() => {
            if (
              !reviewing &&
              current.fields.some((name) => form.getFieldState(name).invalid)
            )
              void form.trigger(current.fields);
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (reviewing) return;
            if (showReview) {
              await form.handleSubmit((values) => {
                setPreview(values);
                setStep(steps.length);
                setEditing(false);
              })();
            } else if (
              await form.trigger(current.fields, { shouldFocus: true })
            ) {
              setStep(step + 1);
            }
          }}
          className="grid gap-5 sm:gap-6"
        >
          {reviewing ? (
            <Review
              request={preview}
              edit={(index) => {
                setPreview(null);
                setStep(index);
                setEditing(true);
              }}
            />
          ) : (
            <current.Content />
          )}
          <div className="mt-1 flex items-center justify-between border-t border-(--line) pt-5">
            <button
              type="button"
              className="flex min-h-10 items-center gap-2 text-sm font-medium text-(--muted) hover:text-(--ink)"
              onClick={back}
            >
              <ArrowLeft size={16} />
              Back
            </button>
            {!reviewing && (
              <button className="request-action">
                {editing
                  ? "Return to review"
                  : step === steps.length - 1
                    ? "Review request"
                    : "Continue"}
                <ArrowRight size={16} />
              </button>
            )}
          </div>
        </form>
      </FormProvider>
    </div>
  );
}
