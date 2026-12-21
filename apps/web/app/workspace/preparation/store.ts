"use server";
import type { components } from "@doxa/api-client";
import { z } from "zod";
import { connection } from "../../session";

export type Package = components["schemas"]["Preparation"];
type Input = components["schemas"]["PreparationInput"];
const path = "/v1/staffing-requests/{id}/preparation";

export async function preparationRequest(
  id: string,
  body?: Input,
): Promise<{ data?: Package; error?: string }> {
  const unavailable = "This approved request is unavailable to your account.";
  if (!z.uuid().safeParse(id).success) return { error: unavailable };
  const server = await connection();
  const expired = "Sign in again to continue.";
  if (!server) return { error: expired };
  const options = { headers: server.headers, params: { path: { id } } };
  try {
    const result = body
      ? await server.api.PUT(path, { ...options, body })
      : await server.api.GET(path, options);
    if (result.data) return { data: result.data };
    switch (result.response.status) {
      case 401:
        return { error: expired };
      case 403:
      case 404:
        return { error: unavailable };
      case 409:
        return {
          error:
            "This work has changed. Copy your edits before refreshing to review the latest version.",
        };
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
