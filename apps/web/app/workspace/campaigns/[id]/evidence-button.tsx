"use client";
import { useFormStatus } from "react-dom";

/** Reading the question can take a few seconds when a model answers. */
export function SearchButton() {
  const { pending } = useFormStatus();
  return (
    <button className="request-action" disabled={pending} aria-busy={pending}>
      {pending ? "Searching…" : "Search"}
    </button>
  );
}
