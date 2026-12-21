import "../../audit/audit.css";
import "../campaigns.css";
import type { components } from "@doxa/api-client";
import { EmptyState, Field, Input } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, read } from "../../audit/api";
import { Frame } from "../../audit/frame";
import { CampaignState } from "../closure";
import { CampaignFailure } from "../failure";
import { InquiryCell } from "../inquiry";
import {
  ForwardBar,
  Screening,
  ScreeningStatus,
  SelectCell,
  SelectHeader,
} from "../screening";
import { identity } from "../../../session";
import {
  ApplicationPanel,
  UnavailableApplication,
  shownDocument,
} from "./application-panel";
import { problems, received, stage } from "./labels";
import { href, pageOf, pageSize, parseState, type ReviewState } from "./state";

type Application = components["schemas"]["Application"];

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Flags({ application }: { application: Application }) {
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

export default async function CampaignApplicationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const state = parseState(await searchParams);
  const path = "/workspace/campaigns/" + id;
  const to = (change: Partial<ReviewState> = {}) => path + href(state, change);
  const api = await auditApi();
  const result = uuid.test(id)
    ? await read(
        api.GET("/v1/campaigns/{id}/applications/page", {
          params: {
            path: { id },
            query: {
              q: state.q,
              status: state.status,
              version: state.version,
              incomplete: state.incomplete,
              sort: state.sort,
              order: state.order,
              page: state.page,
              size: pageSize,
              selected: state.open,
            },
          },
        }),
      )
    : { status: 404 };
  const data = "data" in result ? result.data : null;
  if (!data)
    return (
      <Frame>
        <Back />
        <h1>Campaign applications</h1>
        <CampaignFailure status={"status" in result ? result.status : 503} />
      </Frame>
    );

  const { campaign, selected, total, page } = data;
  const asked = selected
    ? await read(
        api.GET("/v1/campaigns/{id}/inquiries", { params: { path: { id } } }),
      )
    : null;
  const inquiries = asked && "data" in asked ? asked.data : null;
  const me = await identity();
  const recruiter = typeof me === "object" && me?.role === "recruiter";
  const pages = Math.max(1, Math.ceil(total / data.size));
  const filtered =
    state.q !== undefined ||
    state.status !== undefined ||
    state.version !== undefined ||
    state.incomplete !== undefined;
  const close = to({ open: undefined, doc: undefined });
  const step = (target: string | null | undefined, position: number) =>
    target
      ? to({ open: target, doc: undefined, page: pageOf(position) })
      : undefined;
  const open = !!state.open;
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
            <div>
              <button className="request-action">Apply</button>
              <Link className="audit-link" href={path}>
                Clear
              </Link>
            </div>
          </form>
          <Screening campaign={id} enabled={recruiter && !campaign.closed_at}>
            <div className={"campaign-review" + (open ? " is-open" : "")}>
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
                    <div className="campaign-table">
                      <table>
                        <thead>
                          <tr>
                            <SelectHeader />
                            <th scope="col">Application</th>
                            <th scope="col">Version</th>
                            <th scope="col">Stage</th>
                            {!open && <th scope="col">Received</th>}
                            {!open && <th scope="col">Documents</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {data.applications.map((application) => (
                            <tr
                              key={application.id}
                              aria-current={
                                application.id === state.open
                                  ? "true"
                                  : undefined
                              }
                            >
                              <SelectCell application={application} />
                              <th scope="row">
                                <Link
                                  href={to({
                                    open: application.id,
                                    doc: undefined,
                                  })}
                                >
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
                                {open && <Flags application={application} />}
                              </td>
                              {!open && (
                                <td>
                                  {received.format(
                                    new Date(application.received_at),
                                  )}
                                </td>
                              )}
                              {!open && (
                                <td>
                                  <span className="campaign-document">
                                    {application.documents
                                      .map((d) => d.name)
                                      .join(", ")}
                                    <Flags application={application} />
                                  </span>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
              {open &&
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
                  >
                    {inquiries && (
                      <InquiryCell
                        application={selected.application.id}
                        label={
                          selected.application.source_id ?? "this application"
                        }
                        canAsk={inquiries.can_ask}
                        inquiries={inquiries.inquiries.filter(
                          (inquiry) =>
                            inquiry.application_id === selected.application.id,
                        )}
                      />
                    )}
                  </ApplicationPanel>
                ) : (
                  <UnavailableApplication close={close} />
                ))}
            </div>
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
