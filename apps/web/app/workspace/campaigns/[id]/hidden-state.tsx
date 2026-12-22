import type { ReviewState } from "./state";

/** Carries the state a form does not edit. */
export function HiddenState({ state }: { state: ReviewState }) {
  return Object.entries(state).map(([name, value]) =>
    value === undefined ? null : (
      <input key={name} type="hidden" name={name} value={String(value)} />
    ),
  );
}
