import "server-only";
import { connection } from "../../session";
import { auditApi, read } from "../audit/api";

/** The coordinator's week, or the failing status. A lost session redirects. */
export async function loadSchedule(week?: string) {
  const api = await auditApi();
  const query = /^\d{4}-\d{2}-\d{2}$/.test(week ?? "") ? { week } : {};
  return read(api.GET("/v1/interviews/schedule", { params: { query } }));
}

/** The assessor's confirmed interviews, or null when they cannot be loaded. */
export async function myInterviews() {
  const server = await connection();
  try {
    const result = await server?.api.GET("/v1/me/interviews", {
      headers: server.headers,
    });
    return result?.data ?? null;
  } catch {
    return null;
  }
}

/** The assessor's skills and hours, or the failing status. */
export async function myExpertise() {
  const api = await auditApi();
  return read(api.GET("/v1/me/expertise"));
}
