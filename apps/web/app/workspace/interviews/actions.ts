"use server";
import type { components } from "@doxa/api-client";
import { z } from "zod";
import { connection } from "../../session";

export type Invitation = components["schemas"]["InvitationInput"];
export type ExpertiseInput = components["schemas"]["ExpertiseInput"];
type EvaluationInput = components["schemas"]["EvaluationInput"];
export type PlanInput = components["schemas"]["PlanInput"];
export type PlanConfirmation = components["schemas"]["PlanConfirmation"];
/** `stale` means the records changed since they were shown. */
type Reply<T> = { data?: T; error?: string; stale?: boolean };

const unavailable = "Doxa is unavailable. Try again shortly.";

async function send<T>(
  ids: string[],
  messages: Record<number, string>,
  call: (
    server: NonNullable<Awaited<ReturnType<typeof connection>>>,
  ) => Promise<{ data?: T; response: Response }>,
): Promise<Reply<T>> {
  if (!ids.every((id) => z.uuid().safeParse(id).success))
    return { error: messages[404] };
  const server = await connection();
  if (!server) return { error: "Sign in again to continue." };
  try {
    const result = await call(server);
    if (result.response.ok) return { data: result.data ?? ({} as T) };
    const message =
      result.response.status === 401
        ? "Sign in again to continue."
        : messages[result.response.status];
    if (message)
      return { error: message, stale: result.response.status === 409 };
  } catch {
    /* Lost connection */
  }
  return { error: unavailable };
}

const planning = {
  403: "Only coordinators plan interviews.",
  404: "This campaign or applicant is no longer available.",
};

export async function proposeInterviews(campaign: string, input: Invitation) {
  return send(
    [campaign, input.assessor, ...input.applications],
    {
      ...planning,
      409: "An applicant is no longer waiting for this interview. Refresh the schedule.",
      422: "Check the assessor, duration, location and slots. Video interviews need an https:// link, and slots must be in the future.",
    },
    ({ api, headers }) =>
      api.POST("/v1/campaigns/{id}/interviews", {
        headers,
        params: { path: { id: campaign } },
        body: input,
      }),
  );
}

/** Reads a possible schedule. Nothing is saved. */
export async function previewPlan(campaign: string, input: PlanInput) {
  return send(
    [campaign],
    {
      ...planning,
      422: "Use 15 to 240 minutes and a period of up to 31 days, from today and within the next 180 days.",
    },
    ({ api, headers }) =>
      api.POST("/v1/campaigns/{id}/interviews/plan", {
        headers,
        params: { path: { id: campaign } },
        body: input,
      }),
  );
}

/** Books and sends every session of the plan, or none. */
export async function confirmPlan(campaign: string, input: PlanConfirmation) {
  return send(
    [campaign],
    {
      ...planning,
      409: "The schedule changed after this preview. Nothing was booked or sent.",
      422: "Check the links or address. Video interviews need an https:// link. Nothing was booked or sent.",
    },
    ({ api, headers }) =>
      api.POST("/v1/campaigns/{id}/interviews/plan/confirmation", {
        headers,
        params: { path: { id: campaign } },
        body: input,
      }),
  );
}

export async function confirmInterviews(interviews: string[]) {
  return send(
    interviews,
    {
      ...planning,
      409: "An invitation was already sent, a slot has started, or the assessor no longer covers the skill. Refresh the schedule.",
      422: "Select up to 50 invitations.",
    },
    ({ api, headers }) =>
      api.POST("/v1/interviews/confirmation", {
        headers,
        body: { interviews },
      }),
  );
}

export async function discardInterview(id: string) {
  return send(
    [id],
    { ...planning, 409: "This invitation was already sent." },
    ({ api, headers }) =>
      api.DELETE("/v1/interviews/{id}", {
        headers,
        params: { path: { id } },
      }),
  );
}

/** Offers new times for a confirmed interview, in place of the open offers. */
export async function offerTimes(interview: string, slots: string[]) {
  return send(
    [interview],
    {
      403: "Only coordinators offer times.",
      404: "This interview is no longer available.",
      409: "The assessor or the candidate is busy at one of these times, or this request was already answered. Choose other times or refresh the schedule.",
      422: "Offer one to ten different times in the next 180 days.",
    },
    ({ api, headers }) =>
      api.POST("/v1/interviews/{id}/offers", {
        headers,
        params: { path: { id: interview } },
        body: { slots },
      }),
  );
}

/** Records the slot agreed with an applicant who has no account. */
export async function recordTime(interview: string, starts_at: string) {
  return send(
    [interview],
    {
      403: "This applicant has an account and chooses their own time.",
      404: "This interview is no longer available.",
      409: "This time is no longer available. Choose another one or offer new times.",
    },
    ({ api, headers }) =>
      api.POST("/v1/interviews/{id}/recorded-time", {
        headers,
        params: { path: { id: interview } },
        body: { starts_at },
      }),
  );
}

const candidate = {
  403: "Only the candidate can answer this invitation.",
  404: "This interview is no longer available.",
};

export async function chooseTime(interview: string, starts_at: string) {
  return send(
    [interview],
    {
      ...candidate,
      409: "This time is no longer available. Choose another one or ask for a different time.",
    },
    ({ api, headers }) =>
      api.POST("/v1/interviews/{id}/appointment", {
        headers,
        params: { path: { id: interview } },
        body: { starts_at },
      }),
  );
}

export async function requestTime(interview: string, message: string) {
  return send(
    [interview],
    {
      ...candidate,
      409: "You already asked for another time, or this interview has started.",
      422: "Write up to 500 characters.",
    },
    ({ api, headers }) =>
      api.POST("/v1/interviews/{id}/time-requests", {
        headers,
        params: { path: { id: interview } },
        body: { message },
      }),
  );
}

const evaluating = {
  403: "Only the assigned assessor can evaluate this interview.",
  404: "Your assignment has ended, so this evaluation is closed.",
};

/** Saves the assessor's draft over the version it started from. */
export async function saveEvaluation(
  interview: string,
  input: EvaluationInput,
) {
  return send(
    [interview],
    {
      ...evaluating,
      409: "This evaluation was changed in another window. Copy your last edit, then reload the page.",
      422: "An answer could not be saved. Reload the page and try again.",
    },
    ({ api, headers }) =>
      api.PUT("/v1/interviews/{id}/evaluation", {
        headers,
        params: { path: { id: interview } },
        body: input,
      }),
  );
}

export async function submitEvaluation(interview: string, version: number) {
  return send(
    [interview],
    {
      ...evaluating,
      409: "This evaluation changed or was already submitted. Reload the page.",
      422: "Complete the missing answers before you submit.",
    },
    ({ api, headers }) =>
      api.POST("/v1/interviews/{id}/evaluation/submission", {
        headers,
        params: { path: { id: interview } },
        body: { version },
      }),
  );
}

export async function saveExpertise(input: ExpertiseInput) {
  return send(
    [],
    {
      403: "Only assessors keep expertise and availability.",
      422: "List each skill once and use hours that do not overlap on the same day.",
    },
    ({ api, headers }) => api.PUT("/v1/me/expertise", { headers, body: input }),
  );
}
