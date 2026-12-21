"use server";
import type { components } from "@doxa/api-client";
import { z } from "zod";
import { connection } from "../../session";

export type Outcome = components["schemas"]["ScreeningOutcome"];
export type Forwarding = components["schemas"]["Forwarding"];
type Selection = components["schemas"]["ForwardSelection"];
type Reply<T> = { data?: T; error?: string };

const messages: Record<number, string> = {
  401: "Sign in again to continue.",
  403: "Only the campaign's recruiter can do this.",
  404: "This application is unavailable to your account.",
  409: "This changed since you opened it. Refresh to see the latest decisions, then try again.",
  422: "Give a reason to shortlist or reject, in 2,000 characters or fewer.",
};

async function send<T>(
  ids: string[],
  call: (
    server: NonNullable<Awaited<ReturnType<typeof connection>>>,
  ) => Promise<{ data?: T; response: Response }>,
): Promise<Reply<T>> {
  if (!ids.every((id) => z.uuid().safeParse(id).success))
    return { error: messages[404] };
  const server = await connection();
  if (!server) return { error: messages[401] };
  try {
    const result = await call(server);
    if (result.data) return { data: result.data };
    const message = messages[result.response.status];
    if (message) return { error: message };
  } catch {
    /* Lost connection */
  }
  return { error: "Doxa is unavailable. Try again shortly." };
}

export async function decideScreening(
  application: string,
  version: number,
  outcome: Outcome,
  reason: string,
) {
  return send([application], ({ api, headers }) =>
    api.POST("/v1/applications/{application}/screening", {
      headers,
      params: { path: { application } },
      body: { version, outcome, reason: reason.trim() || null },
    }),
  );
}

export async function previewForwarding(campaign: string, ids: string[]) {
  return send([campaign, ...ids], ({ api, headers }) =>
    api.POST("/v1/campaigns/{id}/forwarding/preview", {
      headers,
      params: { path: { id: campaign } },
      body: { applications: ids },
    }),
  );
}

export async function confirmForwarding(
  campaign: string,
  applications: Selection[],
) {
  return send(
    [campaign, ...applications.map((a) => a.id)],
    ({ api, headers }) =>
      api.POST("/v1/campaigns/{id}/forwarding", {
        headers,
        params: { path: { id: campaign } },
        body: { applications },
      }),
  );
}
