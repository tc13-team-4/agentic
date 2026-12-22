/**
 * How the same records are shown. `split` puts the list, the PDF and the
 * review controls side by side. A link with `open` and no view opens `split`.
 */
export const views = ["table", "split", "kanban"] as const;
export type View = (typeof views)[number];

/** Kinds of CV evidence a search can be limited to. */
export const kinds = ["experience", "projects", "training", "skills"] as const;
export type Kind = (typeof kinds)[number];

/** The review state kept in the URL, so a refresh or a saved link returns to it. */
export type ReviewState = {
  view?: View;
  q?: string;
  status?: string;
  version?: number;
  incomplete?: boolean;
  sort?: "received" | "source" | "version";
  order?: "asc" | "desc";
  page?: number;
  open?: string;
  doc?: string;
  /** A question for CV evidence, and the filters read from it. */
  ask?: string;
  /** Exact keywords, comma separated. */
  kw?: string;
  kind?: Kind[];
  /** Keywords must appear in the same job, course or project. */
  same?: boolean;
  in?: "campaign" | "application";
  /** A cited passage, shown over the open document. */
  cite?: string;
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
  const wanted = [params.kind].flat().join(",").split(",");
  const kind = kinds.filter((k) => wanted.includes(k));
  return {
    view: among(views, one(params.view)),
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
    ask: one(params.ask)?.slice(0, 500),
    kw: one(params.kw)?.slice(0, 260),
    kind: kind.length ? kind : undefined,
    same: one(params.same) === "true" ? true : undefined,
    in: among(["campaign", "application"] as const, one(params.in)),
    cite:
      one(params.cite) && uuid.test(one(params.cite)!)
        ? one(params.cite)
        : undefined,
  };
}

/** The query of the same view with some of the state changed. */
export function href(state: ReviewState, change: Partial<ReviewState> = {}) {
  const next = { ...state, ...change };
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(next)) {
    const text = value === undefined ? "" : String(value);
    if (text) query.set(key, text);
  }
  const text = query.toString();
  return text ? "?" + text : "";
}

/** The question and its own filters, which outlive a change of the list filters. */
export const evidenceOf = ({ ask, kw, kind, same }: ReviewState) => ({
  ask,
  kw,
  kind,
  same,
});

/** The page holding a 1-based position. */
export const pageOf = (position: number) =>
  Math.floor((position - 1) / pageSize) + 1;

/** The view shown: the one in the URL, else split when a record is open. */
export const viewOf = (state: ReviewState): View =>
  state.view ?? (state.open ? "split" : "table");
