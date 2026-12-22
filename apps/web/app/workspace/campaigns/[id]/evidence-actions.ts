"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { readFilters } from "./evidence-search";
import { href, kinds, parseState } from "./state";

/** Turns a new question into filters, and shows them with the results. */
export async function askEvidence(campaign: string, form: FormData) {
  if (!z.uuid().safeParse(campaign).success) redirect("/workspace/campaigns");
  const state = parseState(
    Object.fromEntries(
      [...form].filter((field): field is [string, string] => {
        return typeof field[1] === "string";
      }),
    ),
  );
  const read = state.ask ? await readFilters(campaign, state.ask) : null;
  redirect(
    `/workspace/campaigns/${campaign}` +
      href(state, {
        kw: read?.keywords.join(", "),
        kind: read ? kinds.filter((k) => read.kinds.includes(k)) : undefined,
        same: read?.together || undefined,
        status: read?.status ?? state.status,
        version: read?.version ?? state.version,
      }),
  );
}
