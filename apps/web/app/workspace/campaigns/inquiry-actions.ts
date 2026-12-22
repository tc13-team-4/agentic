"use server";
import { z } from "zod";
import { connection } from "../../session";

export type InquiryResult = { error?: string };

const messages: Record<number, string> = {
  400: "Write some plain text within the length limit.",
  401: "Sign in again to continue.",
  403: "Your role cannot do this.",
  404: "This application is not available to your account.",
  409: "A question on this application is already waiting for a reply.",
};

async function send(
  id: string,
  call: (
    server: NonNullable<Awaited<ReturnType<typeof connection>>>,
  ) => Promise<{ response: Response }>,
): Promise<InquiryResult> {
  if (!z.uuid().safeParse(id).success) return { error: messages[404] };
  const server = await connection();
  if (!server) return { error: messages[401] };
  try {
    const { response } = await call(server);
    if (response.ok) return {};
    return {
      error: messages[response.status] ?? "Doxa is unavailable. Try again.",
    };
  } catch {
    return { error: "Doxa is unavailable. Try again shortly." };
  }
}

/** The campaign's recruiter asks the request's manager about one application. */
export async function askManager(
  application: string,
  question: string,
): Promise<InquiryResult> {
  return send(application, ({ api, headers }) =>
    api.POST("/v1/applications/{application}/inquiries", {
      headers,
      params: { path: { application } },
      body: { question },
    }),
  );
}

/** The addressed manager answers once. */
export async function replyToInquiry(
  id: string,
  reply: string,
): Promise<InquiryResult> {
  const result = await send(id, ({ api, headers }) =>
    api.POST("/v1/inquiries/{id}/reply", {
      headers,
      params: { path: { id } },
      body: { reply },
    }),
  );
  return result.error === messages[409]
    ? { error: "This question already has a reply." }
    : result;
}
