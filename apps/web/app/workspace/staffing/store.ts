"use server";

import type { components } from "@doxa/api-client";
import { z } from "zod";
import { connection } from "../../session";
import type { StaffingRequest } from "./schema";

export type StaffingRecord = components["schemas"]["StaffingRecord"];
export type StaffingSummary = components["schemas"]["StaffingSummary"];
export type Result = {
  record?: StaffingRecord;
  issues?: components["schemas"]["Issue"][];
  conflict?: boolean;
  error?: string;
};

const problems: Record<number, string> = {
  400: "Some entries contain characters that cannot be saved. Check pasted text.",
  401: "Your session expired. Sign in again in another tab, then retry here.",
  403: "Your account does not have access to this action.",
  404: "This request is not available to your account.",
  413: "This request is too long to save. Shorten the longest entries.",
};
const path = "/v1/staffing-requests/{id}" as const;

async function request(
  call: (
    server: NonNullable<Awaited<ReturnType<typeof connection>>>,
  ) => Promise<{
    data?: StaffingRecord;
    error?: unknown;
    response: Response;
  }>,
): Promise<Result> {
  const server = await connection();
  if (!server) return { error: problems[401] };
  try {
    const { data, error, response } = await call(server);
    if (data) return { record: data };
    if (response.status === 409) return { conflict: true };
    if (response.status === 422)
      return error as components["schemas"]["InvalidStaffing"];
    if (problems[response.status]) return { error: problems[response.status] };
  } catch {
    // Report a lost connection like any other temporary failure.
  }
  return { error: "Doxa is unavailable. Try again shortly." };
}

export async function loadRequest(id: string): Promise<Result> {
  if (!z.uuid().safeParse(id).success) return { error: problems[404] };
  return request(({ api, headers }) =>
    api.GET(path, { headers, params: { path: { id } } }),
  );
}

export async function saveDraft(
  id: string,
  version: number,
  content: StaffingRequest,
  /** `assisted` means the assistant proposed the content and the manager confirmed it. */
  options: { reply?: string; assisted?: boolean } = {},
) {
  return request(({ api, headers }) =>
    api.PUT(path, {
      headers,
      params: { path: { id } },
      body: { version, content, ...options },
    }),
  );
}

export async function submitDraft(id: string, version: number) {
  return request(({ api, headers }) =>
    api.POST("/v1/staffing-requests/{id}/submit", {
      headers,
      params: { path: { id } },
      body: { version },
    }),
  );
}
export async function reviewRequest(
  id: string,
  body: components["schemas"]["ReviewInput"],
) {
  return request(({ api, headers }) =>
    api.POST("/v1/staffing-requests/{id}/review", {
      headers,
      params: { path: { id } },
      body,
    }),
  );
}
