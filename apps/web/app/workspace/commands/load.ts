"use server";
import { identity } from "../../session";
import { commandsFor, type Command } from "./registry";

export type Loaded = { commands: Command[] } | { error: string };

export async function loadCommands(): Promise<Loaded> {
  const user = await identity();
  if (!user) return { error: "Your session expired. Sign in again." };
  if (user === "unavailable")
    return { error: "Actions could not be loaded. Try again." };
  if (user === "denied" || user.role === "candidate")
    return { error: "This account has no actions here." };
  try {
    return { commands: await commandsFor(user) };
  } catch {
    return { error: "Actions could not be loaded. Try again." };
  }
}
