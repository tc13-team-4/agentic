import { createContext, useContext } from "react";
import { useFormContext } from "react-hook-form";
import { type StaffingRequest } from "./schema";
import {
  type Proposal,
  type Topic,
  topics,
  conflict,
  applyProposal,
  describe,
  previous,
  proposalTarget,
} from "./guide";
export type Batch = { base: StaffingRequest; items: Proposal[] };
const Proposals = createContext<{
  batch: Batch | null;
  setBatch: (batch: Batch | null) => void;
  r: StaffingRequest;
} | null>(null);
export function ProposalProvider({
  r,
  batch,
  setBatch,
  children,
}: {
  r: StaffingRequest;
  batch: Batch | null;
  setBatch: (batch: Batch | null) => void;
  children: React.ReactNode;
}) {
  return (
    <Proposals.Provider value={{ r, batch, setBatch }}>
      {children}
    </Proposals.Provider>
  );
}
export function useProposals() {
  const context = useContext(Proposals);
  if (!context) throw new Error("Missing proposal provider");
  return context;
}
export function Suggestions({ field }: { field?: string }) {
  const { r, batch, setBatch } = useProposals();
  const { setValue } = useFormContext<StaffingRequest>();
  if (!batch) return null;
  const items = batch.items.filter((p) => !field || field === p.field);
  function resolve(items: Proposal[], accept: boolean) {
    if (!batch) return;
    let next = r;
    for (const item of items)
      if (
        accept &&
        !conflict(r, batch.base, item) &&
        !conflict(next, next, item)
      )
        next = applyProposal(next, item);
    for (const field of Object.keys(topics) as Topic[])
      if (next[field] !== r[field])
        setValue(field, next[field], {
          shouldDirty: true,
          shouldValidate: true,
        });
    const rest = batch.items.filter(
      (item) =>
        !items.includes(item) &&
        !(
          accept &&
          items.some(
            (chosen) => proposalTarget(chosen) === proposalTarget(item),
          )
        ),
    );
    const base = { ...batch.base };
    for (const item of items)
      if (accept && next[item.field] !== r[item.field])
        Object.assign(base, { [item.field]: next[item.field] });
    setBatch(rest.length ? { base, items: rest } : null);
  }
  if (!items.length) return null;
  return (
    <>
      {items.map((p, i) => {
        const error = conflict(r, batch.base, p);
        const old = previous(r, p);
        return (
          <section
            className={
              field
                ? "flex flex-wrap items-center gap-x-3 rounded-md bg-(--badge)/70 px-3 py-1 text-sm wrap-anywhere"
                : "border-b border-(--line) pb-3"
            }
            key={i}
          >
            <strong className="text-xs text-(--accent)">
              {field ? "Suggested" : topics[p.field] + " · Suggested"}
            </strong>
            {old && <p className="mt-1 text-xs">Current value · {old}</p>}
            <div className="font-medium">{describe(p)}</div>
            {p.field === "criteria" && (
              <details className="mt-2">
                <summary className="cursor-pointer">Scoring guidance</summary>
                {p.value.anchors.map((a, j) => (
                  <p className="my-1 text-xs" key={j}>
                    {j + 1}. {a}
                  </p>
                ))}
              </details>
            )}
            {error && (
              <p className="mt-2 text-xs" role="alert">
                {field ? "Review in chat before applying." : error}
              </p>
            )}
            <div className={field ? "ml-auto flex gap-3" : "mt-1 flex gap-3"}>
              {!error && (
                <button
                  type="button"
                  aria-label={field ? "Accept " + describe(p) : "Accept"}
                  className="quiet accept-proposal"
                  onClick={() => resolve([p], true)}
                >
                  Accept
                </button>
              )}
              <button
                type="button"
                className="quiet"
                aria-label={
                  field ? "Dismiss " + describe(p) : "Dismiss suggestion"
                }
                onClick={() => resolve([p], false)}
              >
                Dismiss
              </button>
            </div>
          </section>
        );
      })}
      {!field &&
        batch.items.length > 1 &&
        new Set(batch.items.map(proposalTarget)).size === batch.items.length &&
        batch.items.every((p) => !conflict(r, batch.base, p)) && (
          <button
            className="secondary"
            onClick={() => resolve(batch.items, true)}
          >
            Accept all
          </button>
        )}
    </>
  );
}
