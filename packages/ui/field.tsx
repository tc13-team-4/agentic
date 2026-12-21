import type { ComponentProps, ReactNode } from "react";

// Adapted from shadcn/ui's field, input and textarea primitives.
const control =
  "block w-full min-w-0 rounded-lg border border-(--control) bg-(--surface) px-3 text-base font-normal shadow-xs placeholder:text-(--placeholder) hover:border-(--control-hover) focus-visible:border-(--accent) focus-visible:ring-3 focus-visible:ring-(--focus-soft) focus-visible:outline-none aria-invalid:border-(--danger-strong) sm:text-sm";

export function Input(props: ComponentProps<"input">) {
  return (
    <input data-slot="input" className={control + " h-11 sm:h-10"} {...props} />
  );
}

export function Textarea(props: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={
        control + " min-h-11 py-2.5 resize-y field-sizing-content max-h-64"
      }
      {...props}
    />
  );
}

export function Field({
  id,
  label,
  hideLabel,
  optional,
  error,
  children,
}: {
  id: string;
  label: string;
  hideLabel?: boolean;
  optional?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div data-slot="field" className="min-w-0">
      <label className={hideLabel ? "sr-only" : "mb-2 block"} htmlFor={id}>
        {label}
        {optional && (
          <span className="ml-2 text-xs font-normal text-(--muted)">
            Optional
          </span>
        )}
      </label>
      {children}
      {error && (
        <p className="mt-1.5 text-[13px]" id={id + "-error"} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
