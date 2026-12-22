"use client";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useDecision } from "../screening";

/** Where each review key leads. A key without a target does nothing. */
export type KeyTargets = {
  next?: string;
  previous?: string;
  enter?: string;
  escape?: string;
  /** The open application, which the decision key decides on. */
  open?: string;
  /** The address of the page as shown, to notice when a key moved it. */
  place: string;
};

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    !!target.closest("input, textarea, select, [contenteditable]"));

const acting = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  !!target.closest("a, button, summary, [role=button]");

/**
 * Review shortcuts: j or Down for the next application, k or Up for the
 * previous one, Enter opens, Escape closes and d decides. Keys pressed while
 * typing, with a modifier (Ctrl+K opens the command palette) or under an open
 * dialog are left alone.
 */
export function ReviewKeys(targets: KeyTargets) {
  const router = useRouter();
  const decide = useDecision();
  const latest = useRef({ ...targets, decide });
  const moved = useRef(false);
  // Before the new place is painted, so a quick key never uses the old one.
  useLayoutEffect(() => {
    latest.current = { ...targets, decide };
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing ||
        event.defaultPrevented ||
        typing(event.target) ||
        document.querySelector("dialog:modal")
      )
        return;
      const { next, previous, enter, escape, open, decide } = latest.current;
      const key = event.key;
      let target: string | undefined;
      if (key === "j" || key === "ArrowDown") target = next;
      else if (key === "k" || key === "ArrowUp") target = previous;
      else if (key === "Enter" && !acting(event.target)) target = enter;
      else if (key === "Escape") target = escape;
      else if (key === "d" && open && !event.repeat) {
        if (decide(open)) event.preventDefault();
        return;
      }
      if (!target) return;
      event.preventDefault();
      moved.current = true;
      router.push(target, { scroll: false });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  // After a key moves the place, the current application takes the focus.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const current = document.querySelector<HTMLElement>(
      "[data-review-item][aria-current='true'] a",
    );
    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: "nearest" });
  }, [targets.place]);

  return null;
}
