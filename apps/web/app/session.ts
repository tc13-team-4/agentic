import { cookies } from "next/headers";
import createClient from "openapi-fetch";
import type { components, paths } from "@doxa/api-client";

export const cookieName = "doxa-session";
export const demoEnabled = () =>
  process.env.DEMO_MODE === "true" && Boolean(process.env.DEMO_PASSWORD);
/** The account that may use the assistant, or undefined. Skills check roles again. */
export function assistantOwner(user: components["schemas"]["Identity"]) {
  return demoEnabled() &&
    process.env.DOXA_ASSISTANT_TOKEN &&
    ["manager", "hr", "coordinator"].includes(user.role)
    ? user.id
    : undefined;
}
export async function connection() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const api = createClient<paths>({
    baseUrl: "http://127.0.0.1:8080",
    cache: "no-store",
  });
  return { api, headers: { Authorization: "Bearer " + token } };
}
export async function identity() {
  const server = await connection();
  if (!server) return null;
  try {
    const { data, response } = await server.api.GET("/v1/me", {
      headers: server.headers,
    });
    if (response.status === 401) return null;
    if (response.status === 403) return "denied";
    return data ?? "unavailable";
  } catch {
    return "unavailable";
  }
}
/** Returns null when the list cannot be loaded, so it is not mistaken for an empty one. */
export async function staffingRequests() {
  const server = await connection();
  try {
    const result = await server?.api.GET("/v1/staffing-requests", {
      headers: server.headers,
    });
    return result?.data ?? null;
  } catch {
    return null;
  }
}
