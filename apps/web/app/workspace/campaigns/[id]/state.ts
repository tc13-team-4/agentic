/** The review state kept in the URL, so a refresh or a saved link returns to it. */
export type ReviewState = {
  q?: string;
  status?: string;
  version?: number;
  incomplete?: boolean;
  sort?: "received" | "source" | "version";
  order?: "asc" | "desc";
  page?: number;
  open?: string;
  doc?: string;
};

export const pageSize = 25;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sorts = ["received", "source", "version"] as const;
const orders = ["asc", "desc"] as const;

const one = (value: string | string[] | undefined) =>
  [value].flat()[0]?.trim() || undefined;
const positive = (value?: string) =>
  value && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : undefined;
const among = <T extends string>(list: readonly T[], value?: string) =>
  list.find((item) => item === value);

/** Keeps only valid values. Anything else falls back to the default view. */
export function parseState(
  params: Record<string, string | string[] | undefined>,
): ReviewState {
  const status = one(params.status);
  const incomplete = one(params.incomplete);
  const open = one(params.open);
  const doc = one(params.doc);
  return {
    q: one(params.q)?.slice(0, 64),
    status: status && /^[a-z_]{1,32}$/.test(status) ? status : undefined,
    version: positive(one(params.version)),
    incomplete:
      incomplete === "true" ? true : incomplete === "false" ? false : undefined,
    sort: among(sorts, one(params.sort)),
    order: among(orders, one(params.order)),
    page: positive(one(params.page)),
    open: open && uuid.test(open) ? open : undefined,
    doc: doc && uuid.test(doc) ? doc : undefined,
  };
}

/** The query of the same view with some of the state changed. */
export function href(state: ReviewState, change: Partial<ReviewState> = {}) {
  const next = { ...state, ...change };
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(next))
    if (value !== undefined && value !== "") query.set(key, String(value));
  const text = query.toString();
  return text ? "?" + text : "";
}

/** The page holding a 1-based position. */
export const pageOf = (position: number) =>
  Math.floor((position - 1) / pageSize) + 1;
