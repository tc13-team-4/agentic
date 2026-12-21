"use client";
import type { components } from "@doxa/api-client";
import { Field, Textarea } from "@doxa/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Time } from "../staffing/history";
import {
  askManager,
  replyToInquiry,
  type InquiryResult,
} from "./inquiry-actions";

type Inquiry = components["schemas"]["Inquiry"];

const button =
  "inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium disabled:opacity-60";
const primary = `${button} bg-(--accent) text-(--on-accent) hover:bg-(--accent-hover)`;
const secondary = `${button} border border-(--control) hover:bg-(--wash)`;

/** Questions and replies in the order they were written. */
export function InquiryThread({ inquiries }: { inquiries: Inquiry[] }) {
  return (
    <ol className="grid gap-3" aria-label="Manager opinions">
      {inquiries.map((inquiry) => (
        <li key={inquiry.id} className="grid gap-1 text-sm">
          <p className="whitespace-pre-wrap wrap-anywhere">
            <strong className="font-medium">{inquiry.asked_by}</strong> asked{" "}
            <span className="text-(--muted) text-xs">
              <Time value={inquiry.asked_at} />
            </span>
            <br />
            {inquiry.question}
          </p>
          {inquiry.reply && inquiry.replied_at ? (
            <p className="whitespace-pre-wrap wrap-anywhere border-l-2 border-(--accent) pl-2">
              <strong className="font-medium">{inquiry.manager}</strong> replied{" "}
              <span className="text-(--muted) text-xs">
                <Time value={inquiry.replied_at} />
              </span>
              <br />
              {inquiry.reply}
            </p>
          ) : (
            <p className="text-(--muted)">Waiting for {inquiry.manager}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

function Compose({
  id,
  label,
  action,
  max,
  submit,
  onCancel,
}: {
  id: string;
  label: string;
  action: (text: string) => Promise<InquiryResult>;
  max: number;
  submit: string;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return setError("Write something first.");
        start(async () => {
          const result = await action(text);
          setError(result.error);
          if (!result.error) {
            setText("");
            onCancel?.();
            router.refresh();
          }
        });
      }}
    >
      <Field id={id} label={label} error={error}>
        <Textarea
          id={id}
          value={text}
          maxLength={max}
          aria-invalid={!!error}
          aria-describedby={error ? id + "-error" : undefined}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <div className="flex gap-2">
        <button className={primary} disabled={pending}>
          {pending ? "Sending…" : submit}
        </button>
        {onCancel && (
          <button type="button" className={secondary} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/** The recruiter's questions about one application and the manager's replies. */
export function InquiryCell({
  application,
  label,
  inquiries,
  canAsk,
}: {
  application: string;
  /** Names the application for assistive technology. */
  label: string;
  inquiries: Inquiry[];
  canAsk: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const open = inquiries.some((inquiry) => !inquiry.reply);
  return (
    <div className="grid gap-3 min-w-56">
      {inquiries.length > 0 && <InquiryThread inquiries={inquiries} />}
      {canAsk &&
        !open &&
        (asking ? (
          <Compose
            id={"ask-" + application}
            label={`Question about ${label}`}
            max={1000}
            submit="Send to manager"
            action={(text) => askManager(application, text)}
            onCancel={() => setAsking(false)}
          />
        ) : (
          <button
            type="button"
            className={secondary + " justify-self-start"}
            aria-label={`Ask the manager about ${label}`}
            onClick={() => setAsking(true)}
          >
            Ask the manager
          </button>
        ))}
      {!canAsk && !inquiries.length && (
        <span className="text-(--muted)">None</span>
      )}
    </div>
  );
}

/** The manager's answer to one question. */
export function InquiryReply({ id }: { id: string }) {
  return (
    <Compose
      id="reply"
      label="Your reply"
      max={2000}
      submit="Send reply"
      action={(text) => replyToInquiry(id, text)}
    />
  );
}
