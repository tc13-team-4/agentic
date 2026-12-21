"use client";
import type { components } from "@doxa/api-client";
import { useState, type ReactNode } from "react";
import { useDecision } from "../screening";
import type { Outcome } from "../screening-actions";

type Status = components["schemas"]["Application"]["status"];

const kind = "application/x-doxa-application";
const decisions: readonly Status[] = ["deferred", "shortlisted", "rejected"];

/** A card. A recruiter can drag one that is not forwarded onto a decision column. */
export function KanbanCard({
  application,
  status,
  current,
  movable,
  children,
}: {
  application: string;
  status: Status;
  current: boolean;
  movable: boolean;
  children: ReactNode;
}) {
  return (
    <li
      className="campaign-card"
      data-review-item
      aria-current={current ? "true" : undefined}
      draggable={movable || undefined}
      onDragStart={(event) => {
        if (!movable) return event.preventDefault();
        event.dataTransfer.setData(
          kind,
          JSON.stringify({ application, status }),
        );
        event.dataTransfer.effectAllowed = "move";
      }}
    >
      {children}
    </li>
  );
}

/**
 * A stage column. Dropping a card on a decision column opens that card's
 * decision dialog with the column's outcome chosen: the move is recorded only
 * once the dialog is confirmed, with its reason.
 */
export function KanbanColumn({
  status,
  label,
  children,
}: {
  status: Status;
  label: string;
  children: ReactNode;
}) {
  const decide = useDecision();
  const [over, setOver] = useState(false);
  const accepts = decisions.includes(status);
  return (
    <section
      className={"campaign-column" + (over ? " is-over" : "")}
      aria-label={label}
      data-status={status}
      onDragOver={(event) => {
        if (!accepts || !event.dataTransfer.types.includes(kind)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        if (!accepts) return;
        const data = event.dataTransfer.getData(kind);
        if (!data) return;
        event.preventDefault();
        const card = JSON.parse(data) as {
          application: string;
          status: Status;
        };
        if (card.status !== status) decide(card.application, status as Outcome);
      }}
    >
      {children}
    </section>
  );
}
