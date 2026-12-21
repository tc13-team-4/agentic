"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent } from "react";

/** Opens the request named in the address once, for links such as the assistant's. */
export function useLinkedRequest(open: (id: string) => void) {
  const id = useSearchParams().get("request");
  const run = useEffectEvent(open);
  useEffect(() => {
    if (!id) return;
    window.history.replaceState(null, "", "/workspace");
    run(id);
  }, [id]);
}
