import { z } from "zod";

// Mirrors services/ai/assistant/contract.py.
const text = z.string().min(1).max(1500);
export const turnSchema = z.strictObject({
  messages: z
    .array(
      z.strictObject({ role: z.enum(["user", "assistant"]), content: text }),
    )
    .min(1)
    .max(12),
  choice: z.string().max(200).nullish(),
});
export const replySchema = z.strictObject({
  message: text,
  choices: z.array(
    z.strictObject({
      label: text,
      detail: z.string(),
      value: z.string().max(200),
    }),
  ),
  links: z.array(
    z.strictObject({
      label: text,
      href: z.string().regex(/^\/workspace([/?#]|$)/),
    }),
  ),
  // Each renderer parses the data of its own kind.
  blocks: z.array(
    z.strictObject({
      kind: z.string(),
      data: z.record(z.string(), z.unknown()),
    }),
  ),
});
export type ChatTurn = z.infer<typeof turnSchema>;
export type ChatReply = z.infer<typeof replySchema>;
export type Block = ChatReply["blocks"][number];
