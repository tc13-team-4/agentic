import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { connection } from "../../session";

// Compare against the browser's last successful read. Two fast transitions
// can cancel each other out between checks while a tab sees the middle state.
function version(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

export async function GET(request: Request) {
  const session = await connection();
  if (!session) return new Response(null, { status: 401 });
  const read = () =>
    session.api.GET("/v1/inbox", {
      headers: session.headers,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
    });
  const first = await read().catch(() => null);
  if (!first?.data)
    return new Response(null, { status: first?.response.status ?? 503 });
  if (!new URL(request.url).searchParams.has("stream"))
    return Response.json(first.data, {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Inbox-Version": version(first.data),
      },
    });

  // Only send invalidations. Reading the actual items requires a fresh session
  // cookie, including after an account switch in a different tab.
  let checks = 0;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async pull(controller) {
      if (checks) await wait(7000, undefined, { signal: request.signal });
      const snapshot = checks ? (await read()).data : first.data;
      if (!snapshot || request.signal.aborted) return controller.close();
      controller.enqueue(encoder.encode(`data: ${version(snapshot)}\n\n`));
      if (++checks === 18) controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
