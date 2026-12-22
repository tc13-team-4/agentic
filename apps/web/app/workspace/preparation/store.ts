"use server";
import type { components } from "@doxa/api-client";
import { z } from "zod";
import { connection } from "../../session";

export type Package = components["schemas"]["Preparation"];
type Input = components["schemas"]["PreparationInput"];
const path = "/v1/staffing-requests/{id}/preparation";
type Server = NonNullable<Awaited<ReturnType<typeof connection>>>;
type Reply = { data?: Package; error?: string };
export type LaunchAction =
  | { review: components["schemas"]["LaunchReviewInput"] }
  | { revise: components["schemas"]["LaunchRevisionInput"] }
  | { launch: components["schemas"]["LaunchInput"] };

async function send(
  id: string,
  conflict: string,
  call: (
    api: Server["api"],
    options: { headers: Server["headers"]; params: { path: { id: string } } },
  ) => Promise<{ data?: Package; error?: unknown; response: Response }>,
): Promise<Reply> {
  const unavailable = "This approved request is unavailable to your account.";
  if (!z.uuid().safeParse(id).success) return { error: unavailable };
  const server = await connection();
  const expired = "Sign in again to continue.";
  if (!server) return { error: expired };
  const options = { headers: server.headers, params: { path: { id } } };
  try {
    const result = await call(server.api, options);
    if (result.data) return { data: result.data };
    switch (result.response.status) {
      case 401:
        return { error: expired };
      case 403:
      case 404:
        return { error: unavailable };
      case 409:
        return { error: conflict };
      case 413:
        return {
          error:
            "This entry is too long to save. Shorten the longest sections.",
        };
      case 400:
        return { error: "Check your entries for unsupported characters." };
      case 422:
        return {
          error: (
            result.error as components["schemas"]["InvalidStaffing"]
          ).issues
            .map((i) => i.message)
            .join(" "),
        };
    }
  } catch {
    /* Lost connection */
  }
  return { error: "Doxa is unavailable. Try again shortly." };
}

export async function preparationRequest(
  id: string,
  body?: Input,
): Promise<Reply> {
  return send(
    id,
    "This work has changed. Copy your edits before refreshing to review the latest version.",
    (api, options) =>
      body ? api.PUT(path, { ...options, body }) : api.GET(path, options),
  );
}

export async function launchRequest(
  id: string,
  action: LaunchAction,
): Promise<Reply> {
  return send(
    id,
    "This version has changed or was already decided. Refresh to see the latest state.",
    (api, options) => {
      if ("review" in action)
        return api.POST("/v1/staffing-requests/{id}/launch/review", {
          ...options,
          body: action.review,
        });
      if ("revise" in action)
        return api.POST("/v1/staffing-requests/{id}/launch/revisions", {
          ...options,
          body: action.revise,
        });
      return api.POST("/v1/staffing-requests/{id}/launch", {
        ...options,
        body: action.launch,
      });
    },
  );
}
