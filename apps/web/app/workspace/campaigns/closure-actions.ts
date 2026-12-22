"use server";
import { z } from "zod";
import { connection } from "../../session";

export type ClosureResult = { error?: string };

const messages: Record<number, string> = {
  400: "Write a reason in plain text, up to 2000 characters.",
  401: "Sign in again to continue.",
  403: "Your role cannot do this.",
  404: "This campaign is not available to your account.",
  409: "The proposal or campaign changed. Refresh to see the latest version.",
  422: "Not possible now: every application must be rejected, and a new proposal must differ from the current one.",
};

async function send(
  id: string,
  call: (
    server: NonNullable<Awaited<ReturnType<typeof connection>>>,
  ) => Promise<{ response: Response }>,
): Promise<ClosureResult> {
  if (!z.uuid().safeParse(id).success) return { error: messages[404] };
  const server = await connection();
  if (!server) return { error: messages[401] };
  try {
    const { response } = await call(server);
    if (response.ok) return {};
    return {
      error: messages[response.status] ?? "Doxa is unavailable. Try again.",
    };
  } catch {
    return { error: "Doxa is unavailable. Try again shortly." };
  }
}

/** HR or the request's manager proposes, or changes, a no-hire. */
export async function proposeNoHire(
  id: string,
  version: number,
  reason: string,
): Promise<ClosureResult> {
  return send(id, ({ api, headers }) =>
    api.PUT("/v1/campaigns/{id}/closure/proposal", {
      headers,
      params: { path: { id } },
      body: { version, reason },
    }),
  );
}

/** Approves the exact proposal version the caller read. */
export async function approveNoHire(
  id: string,
  version: number,
): Promise<ClosureResult> {
  return send(id, ({ api, headers }) =>
    api.POST("/v1/campaigns/{id}/closure/approvals", {
      headers,
      params: { path: { id } },
      body: { version },
    }),
  );
}

/** HR records the closure both sides approved. */
export async function closeCampaign(
  id: string,
  version: number,
): Promise<ClosureResult> {
  return send(id, ({ api, headers }) =>
    api.POST("/v1/campaigns/{id}/closure", {
      headers,
      params: { path: { id } },
      body: { version },
    }),
  );
}
