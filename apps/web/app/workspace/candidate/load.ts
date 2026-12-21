import "server-only";
import { connection } from "../../session";

/** The candidate's own applications, or null when they cannot be loaded. */
export async function myApplications() {
  const server = await connection();
  try {
    const result = await server?.api.GET("/v1/me/applications", {
      headers: server.headers,
    });
    return result?.data ?? null;
  } catch {
    return null;
  }
}
