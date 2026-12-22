import "server-only";
import type { components } from "@doxa/api-client";
import { redirect } from "next/navigation";
import { connection } from "../../../session";

export type Results = components["schemas"]["EvidenceResults"];
export type Citation = components["schemas"]["Citation"];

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

async function viaAssistant(
  headers: Record<string, string>,
  body: object,
): Promise<Outcome | null> {
  try {
    const response = await fetch("http://127.0.0.1:8000/evidence/search", {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "X-Doxa-Service": process.env.DOXA_ASSISTANT_TOKEN ?? "",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });
    if ([400, 401, 403, 404].includes(response.status))
      return { status: response.status };
    if (!response.ok) return null;
    const evidence = (await response.json()) as Evidence;
    return evidence?.results?.citations ? { evidence } : null;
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
  keywords: string[],
  application?: string,
): Promise<Outcome> {
  const server = await connection();
  if (!server) redirect("/?error=expired");
  const body = { question, keywords, application };
  let outcome = await viaAssistant(server.headers, { campaign, ...body });
  if (!outcome) {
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
