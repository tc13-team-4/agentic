import "server-only";
import type { components } from "@doxa/api-client";
import { redirect } from "next/navigation";
import { connection } from "../../../session";

export type Results = components["schemas"]["EvidenceResults"];
export type Citation = components["schemas"]["Citation"];
export type Filters = components["schemas"]["Filters"];

export type Evidence = {
  results: Results;
  /** Similarity search with the local embedder. Keywords always run. */
  semantic: "ready" | "off" | "unavailable";
  summary_status: "ready" | "off" | "not_configured" | "unavailable" | "empty";
  summary: {
    text: string;
    citations: string[];
    support: "direct" | "partial" | "unconfirmed";
  }[];
};

type Outcome = { evidence: Evidence } | { status: number };

type Server = NonNullable<Awaited<ReturnType<typeof connection>>>;

/** The AI service's answer, a refusal to pass on, or null when it is down. */
async function viaAssistant<T>(
  server: Server,
  path: "search" | "filters",
  body: object,
): Promise<{ data: T } | { status: number } | null> {
  try {
    const response = await fetch("http://127.0.0.1:8000/evidence/" + path, {
      method: "POST",
      headers: {
        ...server.headers,
        "Content-Type": "application/json",
        "X-Doxa-Service": process.env.DOXA_ASSISTANT_TOKEN ?? "",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });
    if ([400, 401, 403, 404].includes(response.status))
      return { status: response.status };
    return response.ok ? { data: (await response.json()) as T } : null;
  } catch {
    return null;
  }
}

/**
 * Asks the AI service, which embeds the question and searches through Axum as
 * this user. If the service is down, Axum's keyword search still answers.
 * Axum alone decides which CVs are searched.
 */
export async function searchEvidence(
  campaign: string,
  question: string,
  filters: Filters,
  application?: string,
): Promise<Outcome> {
  const server = await connection();
  if (!server) redirect("/?error=expired");
  const body = { question, application, ...filters };
  const reply = await viaAssistant<Evidence>(server, "search", {
    campaign,
    ...body,
  });
  let outcome: Outcome;
  if (reply) {
    outcome = "data" in reply ? { evidence: reply.data } : reply;
  } else {
    try {
      const { data, response } = await server.api.POST(
        "/v1/campaigns/{id}/evidence",
        { params: { path: { id: campaign } }, headers: server.headers, body },
      );
      outcome = data
        ? {
            evidence: {
              results: data,
              semantic: "unavailable",
              summary_status: "unavailable",
              summary: [],
            },
          }
        : { status: response.status };
    } catch {
      outcome = { status: 503 };
    }
  }
  if ("status" in outcome && outcome.status === 401)
    redirect("/?error=expired");
  return outcome;
}

/**
 * The filters a question states, or null when the campaign cannot be searched
 * now. Axum reads the question itself if the AI service is down.
 */
export async function readFilters(
  campaign: string,
  question: string,
): Promise<Filters | null> {
  const server = await connection();
  if (!server) redirect("/?error=expired");
  const reply = await viaAssistant<Filters>(server, "filters", {
    campaign,
    question,
  });
  if (reply) return "data" in reply ? reply.data : null;
  try {
    const { data } = await server.api.POST(
      "/v1/campaigns/{id}/evidence/filters",
      {
        params: { path: { id: campaign } },
        headers: server.headers,
        body: { question },
      },
    );
    return data ?? null;
  } catch {
    return null;
  }
}

/** A saved citation, resolved only after Axum checks access again. */
export async function readCitation(id: string): Promise<Citation | null> {
  const server = await connection();
  if (!server) return null;
  try {
    const { data } = await server.api.GET("/v1/evidence/passages/{id}", {
      params: { path: { id } },
      headers: server.headers,
    });
    return data ?? null;
  } catch {
    return null;
  }
}
