import "../../audit/audit.css";
import "../campaigns.css";
import { EmptyState, Field, Input } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auditApi, read } from "../../audit/api";
import { Frame } from "../../audit/frame";
import { CampaignState } from "../closure";
import { CampaignFailure } from "../failure";
import { InquiryCell } from "../inquiry";
import { ForwardBar, Screening } from "../screening";
import { identity } from "../../../session";
import {
  ApplicationPanel,
  UnavailableApplication,
  shownDocument,
} from "./application-panel";
import { EvaluationList } from "./evaluation-list";
import { EvidenceSearch } from "./evidence";
import { readCitation } from "./evidence-search";
import { stage } from "./labels";
import { ReviewKeys, type KeyTargets } from "./review-keys";
import { HiddenState } from "./hidden-state";
import {
  evidenceOf,
  href,
  pageOf,
  pageSize,
  parseState,
  viewOf,
  type ReviewState,
  type View,
} from "./state";
import {
  ApplicationTable,
  KanbanBoard,
  NothingOpen,
  ViewSwitch,
  columnSize,
  columns,
  type Column,
} from "./views";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CampaignApplicationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const asked = parseState(await searchParams);
  const view = viewOf(asked);
  const state = { ...asked, view };
  const path = "/workspace/campaigns/" + id;
  const to = (change: Partial<ReviewState> = {}) => path + href(state, change);
  const api = await auditApi();
  const filters = {
    q: state.q,
    version: state.version,
    incomplete: state.incomplete,
    sort: state.sort,
    order: state.order,
  };
  // Every view reads the same endpoint. The Kanban view reads it once per stage.
  const list = (status: string | undefined, page?: number, size = pageSize) =>
    read(
      api.GET("/v1/campaigns/{id}/applications/page", {
        params: {
          path: { id },
          query: { ...filters, status, page, size, selected: state.open },
        },
      }),
    );
  const kanban = view === "kanban";
  const shown = kanban
    ? columns.filter((s) => !state.status || s === state.status)
    : [];
  const [result, ...stages] = uuid.test(id)
    ? await Promise.all([
        list(state.status, state.page),
        ...shown.map((s) => list(s, 1, columnSize)),
      ])
    : [{ status: 404 }];
  const failed = [result, ...stages].find((r) => !("data" in r && r.data));
  const data = !failed && "data" in result ? result.data : null;
  if (!data)
    return (
      <Frame>
        <Back />
        <h1>Campaign applications</h1>
        <CampaignFailure
          status={failed && "status" in failed ? failed.status : 503}
        />
      </Frame>
    );

  const { campaign, selected, total, page } = data;
  // An application opened from elsewhere shows on its own page of the list.
  if (
    !kanban &&
    selected &&
    asked.page === undefined &&
    pageOf(selected.position) !== page
  )
    redirect(to({ page: pageOf(selected.position) }));
  const board: Column[] = stages.map((column, i) => ({
    status: shown[i],
    total: "data" in column && column.data ? column.data.total : 0,
    applications:
      "data" in column && column.data ? column.data.applications : [],
  }));
  // The manager's questions sit beside the PDF, so only the split view asks.
  const asking =
    selected && view === "split"
      ? await read(
          api.GET("/v1/campaigns/{id}/inquiries", { params: { path: { id } } }),
        )
      : null;
  const inquiries = asking && "data" in asking ? asking.data : null;
  const evaluated =
    selected?.application.status === "forwarded" && view === "split"
      ? await read(
          api.GET("/v1/applications/{id}/evaluations", {
            params: { path: { id: selected.application.id } },
          }),
        )
      : null;
  const evaluations = evaluated && "data" in evaluated ? evaluated.data : [];
  const me = await identity();
  const recruiter =
    typeof me === "object" && me?.role === "recruiter" && !campaign.closed_at;
  const pages = Math.max(1, Math.ceil(total / data.size));
  const filtered =
    state.q !== undefined ||
    state.status !== undefined ||
    state.version !== undefined ||
    state.incomplete !== undefined;
  const split = view === "split";
  // Closing returns to the table with the same application still current.
  const close = to({ view: "table", doc: undefined });
  const forget = to({ view: "table", open: undefined, doc: undefined });
  const step = (target: string | null | undefined, position: number) =>
    target
      ? to({ open: target, doc: undefined, page: pageOf(position) })
      : undefined;
  const opener = (target: View) => (application: string) =>
    to({ view: target, open: application, doc: undefined });
  const listed = data.applications;
  const citation = state.cite ? await readCitation(state.cite) : null;
  const keys: KeyTargets = kanban
    ? { escape: state.open && forget, open: state.open, place: to() }
    : {
        next: selected
          ? step(selected.next, selected.position + 1)
          : listed[0] && to({ open: listed[0].id, doc: undefined }),
        previous: selected
          ? step(selected.previous, selected.position - 1)
          : undefined,
        enter: state.open && !split ? to({ view: "split" }) : undefined,
        escape: state.open ? (split ? close : forget) : undefined,
        open: state.open,
        place: to(),
      };
  return (
    <Frame>
      <Back />
      <h1>{campaign.title}</h1>
      <p className="campaign-meta">
        {campaign.reference} · Current profile V{campaign.profile_version} ·{" "}
        {campaign.applications} applications · {campaign.incomplete} incomplete
        <CampaignState closedAt={campaign.closed_at} />
        {" · "}
        <Link className="audit-link" href={path + "/closure"}>
          {campaign.closed_at ? "Closure record" : "Close without finalists"}
        </Link>
      </p>
      {!campaign.applications ? (
        <div role="status">
          <EmptyState title="No applications yet">
            Imported applications appear here.
          </EmptyState>
        </div>
      ) : (
        <>
          <EvidenceSearch
            campaign={id}
            state={state}
            to={to}
            application={state.open}
          />
          <form
            key={to()}
            className="audit-filters campaign-filters"
            aria-label="Filter applications"
          >
            <Field id="q" label="Search">
              <Input
                id="q"
                name="q"
                type="search"
                maxLength={64}
                placeholder="Source ID or document name"
                defaultValue={state.q}
              />
            </Field>
            <Field id="status" label="Stage">
              <select id="status" name="status" defaultValue={state.status}>
                <option value="">All stages</option>
                {data.stages.map(({ status, count }) => (
                  <option key={status} value={status}>
                    {stage(status)} ({count})
                  </option>
                ))}
                {/* A question can ask for a stage no application has reached. */}
                {state.status &&
                  !data.stages.some((s) => s.status === state.status) && (
                    <option value={state.status}>
                      {stage(state.status)} (0)
                    </option>
                  )}
              </select>
            </Field>
            <Field id="version" label="Profile version">
              <select id="version" name="version" defaultValue={state.version}>
                <option value="">All versions</option>
                {data.versions.map(({ version, count }) => (
                  <option key={version} value={version}>
                    V{version} ({count})
                  </option>
                ))}
                {state.version &&
                  !data.versions.some((v) => v.version === state.version) && (
                    <option value={state.version}>V{state.version} (0)</option>
                  )}
              </select>
            </Field>
            <Field id="incomplete" label="Documents">
              <select
                id="incomplete"
                name="incomplete"
                defaultValue={state.incomplete?.toString()}
              >
                <option value="">All</option>
                <option value="true">Incomplete only</option>
                <option value="false">Complete only</option>
              </select>
            </Field>
            <Field id="sort" label="Sort by">
              <select id="sort" name="sort" defaultValue={state.sort}>
                <option value="received">Received</option>
                <option value="source">Source ID</option>
                <option value="version">Profile version</option>
              </select>
            </Field>
            <Field id="order" label="Order">
              <select id="order" name="order" defaultValue={state.order}>
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </Field>
            {/* The view stays; the open application may no longer match. */}
            <HiddenState state={{ view, ...evidenceOf(state) }} />
            <div>
              <button className="request-action">Apply</button>
              <Link
                className="audit-link"
                href={path + href({ view, ...evidenceOf(state) })}
              >
                Clear
              </Link>
            </div>
          </form>
          <ViewSwitch view={view} to={(target) => to({ view: target })} />
          <p className="campaign-keys">
            {kanban
              ? "Keys: Esc clears the current card"
              : "Keys: j or ↓ next, k or ↑ previous, Enter opens, Esc closes"}
            {recruiter && ", d decides"}.
          </p>
          <Screening campaign={id} enabled={recruiter}>
            <ReviewKeys {...keys} />
            {kanban ? (
              <KanbanBoard
                board={board}
                current={state.open}
                movable={recruiter}
                open={opener("split")}
                more={(status) =>
                  to({ view: "table", status, page: undefined })
                }
              />
            ) : (
              <div className={"campaign-review" + (split ? " is-open" : "")}>
                <section className="campaign-results" aria-label="Applications">
                  {!total ? (
                    <div role="status">
                      <EmptyState title="No matching applications">
                        {filtered
                          ? "Change or clear the search and filters."
                          : "No application is listed here."}
                      </EmptyState>
                    </div>
                  ) : (
                    <>
                      <ForwardBar />
                      <ApplicationTable
                        applications={listed}
                        compact={split}
                        current={state.open}
                        open={opener("split")}
                      />
                      <nav className="campaign-pages" aria-label="Pages">
                        {page > 1 ? (
                          <Link
                            className="audit-link"
                            href={to({ page: page - 1 })}
                          >
                            Previous page
                          </Link>
                        ) : (
                          <span />
                        )}
                        <span>
                          Page {page} of {pages} · {total} matching
                        </span>
                        {page < pages ? (
                          <Link
                            className="audit-link"
                            href={to({ page: page + 1 })}
                          >
                            Next page
                          </Link>
                        ) : (
                          <span />
                        )}
                      </nav>
                    </>
                  )}
                </section>
                {split &&
                  (selected ? (
                    <ApplicationPanel
                      application={selected.application}
                      position={selected.position}
                      total={total}
                      document={shownDocument(selected.application, state.doc)}
                      previous={step(selected.previous, selected.position - 1)}
                      next={step(selected.next, selected.position + 1)}
                      close={close}
                      select={(doc) => to({ doc })}
                      citation={citation}
                    >
                      <EvaluationList
                        application={selected.application.id}
                        evaluations={evaluations}
                      />
                      {inquiries && (
                        <InquiryCell
                          application={selected.application.id}
                          label={
                            selected.application.source_id ?? "this application"
                          }
                          canAsk={inquiries.can_ask}
                          inquiries={inquiries.inquiries.filter(
                            (inquiry) =>
                              inquiry.application_id ===
                              selected.application.id,
                          )}
                        />
                      )}
                    </ApplicationPanel>
                  ) : state.open ? (
                    <UnavailableApplication close={forget} />
                  ) : (
                    <NothingOpen />
                  ))}
              </div>
            )}
          </Screening>
        </>
      )}
    </Frame>
  );
}

function Back() {
  return (
    <Link
      className="audit-link mb-6 inline-flex items-center gap-2"
      href="/workspace/campaigns"
    >
      <ArrowLeft size={16} />
      Applications
    </Link>
  );
}
