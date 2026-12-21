"use server";

import { assistantOwner, connection, identity } from "../../session";
import { replySchema, turnSchema, type ChatReply } from "./contract";

const unavailable =
  "The assistant is unavailable. Try again, or keep working in the workspace.";
const problems: Record<number, string> = {
  401: "Your session expired. Sign in again.",
  403: "Your account does not have access to the assistant.",
};

export async function askAssistant(
  data: unknown,
): Promise<{ reply: ChatReply } | { error: string }> {
  const user = await identity();
  const server = await connection();
  if (!user || !server) return { error: problems[401] };
  if (user === "unavailable") return { error: unavailable };
  if (user === "denied" || !assistantOwner(user))
    return { error: problems[403] };
  const turn = turnSchema.safeParse(data);
  if (!turn.success)
    return { error: "Shorten your message to 1,500 characters or fewer." };
  try {
    const response = await fetch("http://127.0.0.1:8000/assistant/chat", {
      method: "POST",
      headers: {
        ...server.headers,
        "Content-Type": "application/json",
        "X-Doxa-Service": process.env.DOXA_ASSISTANT_TOKEN!,
      },
      body: JSON.stringify(turn.data),
      cache: "no-store",
      signal: AbortSignal.timeout(50000),
    });
    if (!response.ok)
      return { error: problems[response.status] ?? unavailable };
    const reply = replySchema.safeParse(await response.json());
    return reply.success ? { reply: reply.data } : { error: unavailable };
  } catch {
    return { error: unavailable };
  }
}
