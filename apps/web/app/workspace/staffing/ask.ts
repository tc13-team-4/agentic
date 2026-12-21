"use server";

import { z } from "zod";
import { demoEnabled, identity } from "../../session";
import { criterionSchema } from "./schema";
import { replySchema, topics } from "./guide";

const entry = z.string().max(1500);
const input = z.object({
  topic: z.string().refine((value) => Object.hasOwn(topics, value)),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: entry }))
    .min(1)
    .max(12),
  request: z.object({
    jobTitle: entry,
    department: entry,
    justification: entry,
    targetDate: entry,
    vacancies: z.array(z.object({ location: entry, count: entry })),
    responsibilities: z.array(entry),
    essential: z.array(entry),
    preferred: z.array(entry),
    trainable: z.array(entry),
    criteria: z.array(criterionSchema),
  }),
});

export async function askDoxa(data: unknown) {
  const token = process.env.DOXA_GUIDE_TOKEN;
  const denied =
    "Check your manager access and sign in again. Local guidance is still available.";
  const limit =
    "Shorten long entries before trying Qwen again. Continue with local guidance.";
  if (!demoEnabled() || !token) return { error: denied };
  const user = await identity();
  if (!user || typeof user === "string" || user.role !== "manager")
    return { error: denied };
  const parsed = input.safeParse(data);
  if (!parsed.success) return { error: limit };
  const body = JSON.stringify(parsed.data);
  if (body.length > 24000) return { error: limit };
  try {
    const res = await fetch("http://127.0.0.1:8000/staffing/guide", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(22000),
    });
    if (res.status === 429 || res.status === 504) {
      const reason = res.status === 429 ? "Qwen is busy." : "Qwen timed out.";
      return {
        error:
          reason +
          " Your reply is still here. Check it against the local question or try Qwen again later.",
      };
    }
    if (!res.ok) return null;
    return replySchema.safeParse(await res.json()).data ?? null;
  } catch {
    return null;
  }
}
