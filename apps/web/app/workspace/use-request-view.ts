"use client";
import { useSearchParams } from "next/navigation";
import { requestView } from "./view";

// The address decides which view is open, so links and the command palette can reach it.
export function useRequestView(home: string, clarification?: string) {
  const params = useSearchParams();
  const open =
    params.get("view") === requestView ||
    (!!clarification && params.get("request") === clarification);
  function setOpen(value: boolean) {
    if (value !== open || params.has("request"))
      window.history.pushState(
        null,
        "",
        value ? `${home}?view=${requestView}` : home,
      );
  }
  return [open, setOpen] as const;
}
