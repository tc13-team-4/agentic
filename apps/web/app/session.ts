import { cookies } from "next/headers";
import createClient from "openapi-fetch";
import type { paths } from "@doxa/api-client";

export const cookieName = "doxa-session";
export const demoEnabled = () =>
  process.env.DEMO_MODE === "true" && Boolean(process.env.DEMO_PASSWORD);
export async function identity() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const api = createClient<paths>({
    baseUrl: "http://127.0.0.1:8080",
    cache: "no-store",
  });
  try {
    const { data, response } = await api.GET("/v1/me", {
      headers: { Authorization: "Bearer " + token },
    });
    if (response.status === 401) return null;
    if (response.status === 403) return "denied";
    return data ?? "unavailable";
  } catch {
    return "unavailable";
  }
}
