import type { components } from "@doxa/api-client";
import { useId } from "react";
import { formats } from "./format";

export type Format = components["schemas"]["InterviewFormat"];

export function FormatField({
  value,
  change,
}: {
  value: Format;
  change: (format: Format) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend>Format</legend>
      <div>
        {(Object.keys(formats) as Format[]).map((f) => (
          <label key={f} className="mr-4 inline-flex items-center gap-2">
            <input
              type="radio"
              name={name}
              className="size-4 accent-(--accent)"
              checked={value === f}
              onChange={() => change(f)}
            />
            {formats[f]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function LocationField({
  label,
  format,
  value,
  change,
}: {
  label: string;
  format: Format;
  value: string;
  change: (value: string) => void;
}) {
  return (
    <label>
      {label}
      <input
        type={format === "video" ? "url" : "text"}
        placeholder={format === "video" ? "https://" : undefined}
        maxLength={500}
        value={value}
        onChange={(e) => change(e.target.value)}
        required
      />
    </label>
  );
}

export function PreparationField({
  value,
  change,
}: {
  value: string;
  change: (value: string) => void;
}) {
  return (
    <label>
      Preparation details (optional)
      <textarea
        className="review-note"
        rows={3}
        maxLength={2000}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
