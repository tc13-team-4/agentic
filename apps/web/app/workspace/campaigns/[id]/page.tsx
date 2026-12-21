import "../campaigns.css";
import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, read } from "../../audit/api";
import { Frame } from "../../audit/frame";
import { CampaignFailure } from "../failure";
import {
  ForwardBar,
  Screening,
  ScreeningStatus,
  SelectCell,
  SelectHeader,
} from "../screening";
import { identity } from "../../../session";

type Document = components["schemas"]["Document"];

const problems: Record<Document["extraction"], string> = {
  readable: "",
  no_text: "No extractable text",
  unreadable: "Unreadable file",
  missing: "File missing",
};

const received = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "Africa/Algiers",
});

function DocumentCell({
  application,
  document,
}: {
  application: string;
  document: Document;
}) {
  const problem = problems[document.extraction];
  return (
    <span className="campaign-document">
      {document.available ? (
        <a
          href={`/workspace/documents/${application}/${document.id}`}
          target="_blank"
          rel="noopener"
        >
          {document.name}
        </a>
      ) : (
        <span>{document.name}</span>
      )}
      {problem && <span className="campaign-flag">{problem}</span>}
    </span>
  );
}

export default async function CampaignApplicationsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const api = await auditApi();
  const result = /^[0-9a-f-]{36}$/i.test(id)
    ? await read(
        api.GET("/v1/campaigns/{id}/applications", {
          params: { path: { id } },
        }),
      )
    : { status: 404 };
  const data = "data" in result ? result.data : null;
  const me = data ? await identity() : null;
  const recruiter = typeof me === "object" && me?.role === "recruiter";
  return (
    <Frame>
      <Link
        className="audit-link mb-6 inline-flex items-center gap-2"
        href="/workspace/campaigns"
      >
        <ArrowLeft size={16} />
        Applications
      </Link>
      {!data ? (
        <>
          <h1>Campaign applications</h1>
          <CampaignFailure status={"status" in result ? result.status : 503} />
        </>
      ) : (
        <>
          <h1>{data.campaign.title}</h1>
          <p className="campaign-meta">
            {data.campaign.reference} · Current profile V
            {data.campaign.profile_version} · {data.campaign.applications}{" "}
            applications · {data.campaign.incomplete} incomplete
          </p>
          {!data.applications.length ? (
            <div role="status">
              <EmptyState title="No applications yet">
                Imported applications appear here.
              </EmptyState>
            </div>
          ) : (
            <Screening campaign={id} enabled={recruiter}>
              <ForwardBar />
              <div className="campaign-table">
                <table>
                  <thead>
                    <tr>
                      <SelectHeader />
                      <th scope="col">Application</th>
                      <th scope="col">Profile version</th>
                      <th scope="col">Status</th>
                      <th scope="col">Received</th>
                      <th scope="col">Documents</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.applications.map((application) => (
                      <tr key={application.id}>
                        <SelectCell application={application} />
                        <th scope="row">
                          {application.source_id ?? "Application"}
                          {application.candidate && (
                            <span className="campaign-candidate">
                              {application.candidate}
                            </span>
                          )}
                        </th>
                        <td>V{application.profile_version}</td>
                        <td>
                          <ScreeningStatus application={application} />
                          {application.incomplete && (
                            <span className="campaign-flag">Incomplete</span>
                          )}
                        </td>
                        <td>
                          {received.format(new Date(application.received_at))}
                        </td>
                        <td>
                          {application.documents.length ? (
                            application.documents.map((document) => (
                              <DocumentCell
                                key={document.id}
                                application={application.id}
                                document={document}
                              />
                            ))
                          ) : (
                            <span className="campaign-flag">No documents</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Screening>
          )}
        </>
      )}
    </Frame>
  );
}
