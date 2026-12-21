import { useEffect, useState } from "react";
import type { components } from "@doxa/api-client";

type Snapshot = components["schemas"]["Inbox"];
const feed = "/workspace/inbox-feed";

const changed = "doxa:inbox";
export function invalidateInbox() {
  window.dispatchEvent(new Event(changed));
}

export function useInbox(viewer: string | undefined, open: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!viewer) return;
    let source: EventSource | undefined;
    let timer: number;
    let version: string | null = null;
    let refreshAfter = 0;
    let pending: AbortController | undefined;
    function stop() {
      source?.close();
      source = undefined;
      clearTimeout(timer);
      pending?.abort();
      pending = undefined;
    }
    async function refresh() {
      if (pending) return;
      const controller = (pending = new AbortController());
      try {
        const response = await fetch(feed, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(12000),
          ]),
        });
        const data: Snapshot | null = response.ok
          ? await response.json()
          : null;
        if (!controller.signal.aborted) {
          version = response.headers.get("X-Inbox-Version");
          refreshAfter = data ? Date.now() + 60000 : 0;
          setSnapshot(data?.viewer === viewer ? data : null);
          if (
            response.status === 401 ||
            response.status === 403 ||
            (data && data.viewer !== viewer)
          )
            stop();
        }
      } catch {
        if (!controller.signal.aborted) {
          refreshAfter = 0;
          setSnapshot(null);
        }
      } finally {
        if (pending === controller) pending = undefined;
      }
    }
    function fallback() {
      stop();
      void refresh();
      timer = window.setTimeout(start, open ? 12000 : 30000);
    }
    function start() {
      stop();
      if (document.hidden) return;
      if (!open || !window.EventSource) return fallback();
      const stream = (source = new EventSource(feed + "?stream=1"));
      // A proxy can buffer events without reporting a disconnect.
      function watchdog() {
        clearTimeout(timer);
        timer = window.setTimeout(fallback, 18000);
      }
      watchdog();
      stream.onmessage = (event) => {
        if (source !== stream) return;
        watchdog();
        if (event.data !== version || Date.now() >= refreshAfter)
          void refresh();
      };
      stream.onerror = () => {
        if (source === stream) fallback();
      };
    }
    start();
    document.addEventListener("visibilitychange", start);
    window.addEventListener(changed, start);
    window.addEventListener("online", start);
    window.addEventListener("focus", start);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", start);
      window.removeEventListener(changed, start);
      window.removeEventListener("online", start);
      window.removeEventListener("focus", start);
    };
  }, [viewer, open, retry]);
  return {
    items:
      snapshot === null
        ? null
        : snapshot?.viewer === viewer
          ? snapshot?.items
          : undefined,
    reload: () => setRetry((n) => n + 1),
  };
}
