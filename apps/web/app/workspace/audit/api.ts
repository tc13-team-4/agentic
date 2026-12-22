import "server-only";
import type { paths } from "@doxa/api-client";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import createClient from "openapi-fetch";
import { cookieName } from "../../session";

export async function auditApi() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) redirect("/?error=expired");
  return createClient<paths>({
    baseUrl: "http://127.0.0.1:8080",
    cache: "no-store",
    headers: { Authorization: "Bearer " + token },
  });
}

/** Resolves to the data or the failing HTTP status. 503 covers an unreachable API. */
export async function read<T>(
  request: Promise<{ data?: T; response: Response }>,
): Promise<{ data: T } | { status: number }> {
  let result;
  try {
    result = await request;
  } catch {
    return { status: 503 };
  }
  if (result.response.status === 401) redirect("/?error=expired");
  return result.data === undefined
    ? { status: result.response.status }
    : { data: result.data };
}
