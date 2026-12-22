"use client";
import "./interviews.css";
import { useId } from "react";
import { slotLabel } from "./format";

type Slot = { starts_at: string; ends_at: string };

/** The picked start while it is still offered. A single offer needs no pick. */
export const chosenSlot = (slots: Slot[], picked: string) =>
  slots.length === 1
    ? slots[0].starts_at
    : slots.find((s) => s.starts_at === picked)?.starts_at;

export function SlotChoice({
  slots,
  value,
  onChange,
}: {
  slots: Slot[];
  value?: string;
  onChange: (starts_at: string) => void;
}) {
  const name = useId();
  return slots.map((slot) => (
    <label key={slot.starts_at}>
      <input
        type="radio"
        name={name}
        className="size-4 accent-(--accent)"
        checked={value === slot.starts_at}
        onChange={() => onChange(slot.starts_at)}
      />
      {slotLabel(slot)}
    </label>
  ));
}
