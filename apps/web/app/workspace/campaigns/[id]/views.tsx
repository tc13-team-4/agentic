import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import { Columns3, PanelsLeftRight, Table2 } from "lucide-react";
import Link from "next/link";
import { ScreeningStatus, SelectCell, SelectHeader } from "../screening";
import { KanbanCard, KanbanColumn } from "./kanban-moves";
import { problems, received, statusLabels } from "./labels";
import type { View } from "./state";

type Application = components["schemas"]["Application"];
type Status = Application["status"];

/** The Kanban columns, in screening order. */
export const columns: readonly Status[] = [
  "received",
  "deferred",
  "shortlisted",
  "rejected",
  "forwarded",
];
/** The most cards a column shows. The rest are a link away. */
export const columnSize = 10;

export function Flags({ application }: { application: Application }) {
  const flags = new Set(
    application.documents.map((d) => problems[d.extraction]).filter(Boolean),
  );
  if (!application.documents.length) flags.add("No documents");
  return (
    <>
      {application.incomplete && (
        <span className="campaign-flag">Incomplete</span>
      )}
      {[...flags].map((flag) => (
        <span key={flag} className="campaign-flag">
          {flag}
        </span>
      ))}
    </>
  );
}

const choices = [
  { view: "table", label: "Table", Icon: Table2 },
  { view: "split", label: "Split", Icon: PanelsLeftRight },
  { view: "kanban", label: "Kanban", Icon: Columns3 },
] as const;

/** Switches view. Each link keeps the filters and the open application. */
export function ViewSwitch({
  view,
  to,
}: {
  view: View;
  to: (view: View) => string;
}) {
  return (
    <nav className="campaign-views" aria-label="Views">
      {choices.map(({ view: choice, label, Icon }) => (
        <Link
          key={choice}
          href={to(choice)}
          aria-current={choice === view ? "page" : undefined}
          scroll={false}
        >
          <Icon size={16} aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** The list of the table and split views. The split view shows fewer columns. */
export function ApplicationTable({
  applications,
  compact,
  current,
  open,
}: {
  applications: Application[];
  compact: boolean;
  current?: string;
  open: (application: string) => string;
}) {
  return (
    <div className="campaign-table">
      <table>
        <thead>
          <tr>
            <SelectHeader />
            <th scope="col">Application</th>
            <th scope="col">Version</th>
            <th scope="col">Stage</th>
            {!compact && <th scope="col">Received</th>}
            {!compact && <th scope="col">Documents</th>}
          </tr>
        </thead>
        <tbody>
          {applications.map((application) => (
            <tr
              key={application.id}
              data-review-item
              aria-current={application.id === current ? "true" : undefined}
            >
              <SelectCell application={application} />
              <th scope="row">
                <Link href={open(application.id)} scroll={false}>
                  {application.source_id ?? "Application"}
                </Link>
                {application.candidate && (
                  <span className="campaign-candidate">
                    {application.candidate}
                  </span>
                )}
              </th>
              <td>V{application.profile_version}</td>
              <td>
                <ScreeningStatus application={application} />
                {compact && <Flags application={application} />}
              </td>
              {!compact && (
                <td>{received.format(new Date(application.received_at))}</td>
              )}
              {!compact && (
                <td>
                  <span className="campaign-document">
                    {application.documents.map((d) => d.name).join(", ")}
                    <Flags application={application} />
                  </span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type Column = {
  status: Status;
  total: number;
  applications: Application[];
};

/**
 * One column per screening stage, each read from the server under the same
 * filters. Cards keep their own stage and Decide button.
 */
export function KanbanBoard({
  board,
  current,
  movable,
  open,
  more,
}: {
  board: Column[];
  current?: string;
  movable: boolean;
  open: (application: string) => string;
  more: (status: Status) => string;
}) {
  return (
    <div className="campaign-board">
      {board.map(({ status, total, applications }) => {
        const label = statusLabels[status];
        return (
          <KanbanColumn key={status} status={status} label={label}>
            <h2>
              {label} <span className="campaign-count">{total}</span>
            </h2>
            {applications.length ? (
              <ul>
                {applications.map((application) => (
                  <KanbanCard
                    key={application.id}
                    application={application.id}
                    status={application.status}
                    current={application.id === current}
                    movable={movable && application.status !== "forwarded"}
                  >
                    <Link href={open(application.id)}>
                      {application.source_id ?? "Application"}
                    </Link>
                    {application.candidate && (
                      <span className="campaign-candidate">
                        {application.candidate}
                      </span>
                    )}
                    <span className="campaign-candidate">
                      V{application.profile_version} · Received{" "}
                      {received.format(new Date(application.received_at))}
                    </span>
                    <Flags application={application} />
                    <ScreeningStatus application={application} />
                  </KanbanCard>
                ))}
              </ul>
            ) : (
              <p className="campaign-candidate">None</p>
            )}
            {total > applications.length && (
              <Link className="audit-link" href={more(status)}>
                Show all {total} in the table
              </Link>
            )}
          </KanbanColumn>
        );
      })}
    </div>
  );
}

/** The split view with nothing open yet. */
export function NothingOpen() {
  return (
    <section className="campaign-panel" aria-label="Application">
      <div role="status" className="campaign-viewer-state">
        <EmptyState title="Choose an application">
          Pick one in the list, or press j to open the first.
        </EmptyState>
      </div>
    </section>
  );
}
