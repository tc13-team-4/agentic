"use client";
import { useSearchParams } from "next/navigation";
import { requestView } from "./view";

// The address decides which view is open, so links and the command palette can reach it.
export function useRequestView(home: string) {
  const open = useSearchParams().get("view") === requestView;
  function setOpen(value: boolean) {
    if (value !== open)
      window.history.pushState(
        null,
        "",
        value ? `${home}?view=${requestView}` : home,
      );
  }
  return [open, setOpen] as const;
}
