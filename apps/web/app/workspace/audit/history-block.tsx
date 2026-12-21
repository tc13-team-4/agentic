"use client";

import { useEffect, useRef, useState } from "react";
import { Failure } from "./failure";
import { CampaignHistory } from "./history";
import { loadHistory } from "./load";

/**
 * Renders the assistant's "campaign_history" block. The block holds only IDs and
 * dates. Opening the panel again reads the log again with the current access.
 */
export default function HistoryBlock({ data }: { data: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof loadHistory>>>();
  const key = JSON.stringify(data);
  useEffect(() => {
    let latest = 0;
    let shown = false;
    // A closed panel has no width. The first call reports the initial size.
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const opened = !shown && contentRect.width > 0;
      shown = contentRect.width > 0;
      if (!opened) return;
      const read = ++latest;
      loadHistory(JSON.parse(key))
        .catch(() => ({ status: 503 }))
        .then((loaded) => read === latest && setResult(loaded));
    });
    observer.observe(box.current!);
    return () => {
      latest = -1;
      observer.disconnect();
    };
  }, [key]);
  return (
    <div ref={box}>
      {!result ? (
        <p role="status">Reading the audit log…</p>
      ) : "data" in result ? (
        <CampaignHistory history={result.data} />
      ) : (
        <Failure status={result.status} />
      )}
    </div>
  );
}
