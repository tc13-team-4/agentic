"use client";
import "./staffing.css";

import { ProposalProvider } from "./suggestions";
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
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { roles } from "../../roles";
import { emptyLocation, requestSchema, type StaffingRequest } from "./schema";
import { steps, checklist } from "./steps";
import { Review } from "./review";

const labels = [...steps.map((step) => step.title), "Review"];

export default function Requests({
  connected,
  department,
  open,
  setOpen,
}: {
  connected: boolean;
  department: string;
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  const [chat, setChat] = useState(false);
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);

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
      responsibilities: [],
      essential: [],
      criteria: [],
      preferred: [],
      trainable: [],
    },
  });
  const request = useWatch({ control: form.control }) as StaffingRequest;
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
  const grid = current?.id === "grid";
  const gaps = checklist(request).map((check) => check.messages);
  function go(index: number, edit = false) {
    setStep(index);
    setEditing(edit);
  }
  return (
    <FormProvider {...form}>
      <ProposalProvider r={request}>
        <div className="request-shell">
          <div className="request mx-auto max-w-[800px] px-5 py-6 sm:px-9 sm:py-8">
            <div className="flex items-center justify-between gap-3">
              <h1>New staffing request</h1>
              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-xs font-medium text-(--accent)">
                <Eye size={14} />
                Preview
              </span>
            </div>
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
                aria-expanded={chat}
                onClick={() => setChat(!chat)}
              >
                <MessagesSquare size={16} color="var(--accent)" />
                {chat ? "Hide chat" : grid ? "Build with Doxa" : "Ask Doxa"}
              </button>
            </div>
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
                <Review request={request} edit={(i) => go(i, true)} />
              )}
              <div className="flex items-center justify-between border-t border-(--line) pt-4">
                <button
                  type="button"
                  className="quiet"
                  onClick={() => (step ? go(step - 1) : setOpen(false))}
                >
                  <ArrowLeft size={16} />
                  Back
                </button>
                {current && (
                  <button className="request-action">
                    {editing
                      ? "Return to review"
                      : grid
                        ? "Review request"
                        : "Continue"}
                    <ArrowRight size={16} />
                  </button>
                )}
              </div>
            </form>
          </div>
          <Assistant
            connected={connected}
            r={request}
            visible={chat}
            step={step}
            go={go}
            close={() => setChat(false)}
          />
        </div>
      </ProposalProvider>
    </FormProvider>
  );
}
