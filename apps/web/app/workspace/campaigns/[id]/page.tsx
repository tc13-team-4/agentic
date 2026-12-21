import "../campaigns.css";
import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, read } from "../../audit/api";
import { Frame } from "../../audit/frame";
import { CampaignFailure } from "../failure";
import { InquiryCell } from "../inquiry";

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
  const valid = /^[0-9a-f-]{36}$/i.test(id);
  const [result, asked] = valid
    ? await Promise.all([
        read(
          api.GET("/v1/campaigns/{id}/applications", {
            params: { path: { id } },
          }),
        ),
        read(
          api.GET("/v1/campaigns/{id}/inquiries", {
            params: { path: { id } },
          }),
        ),
      ])
    : [{ status: 404 }, { status: 404 }];
  const inquiries = "data" in asked ? asked.data : null;
  const data = "data" in result ? result.data : null;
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
            <div className="campaign-table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Application</th>
                    <th scope="col">Profile version</th>
                    <th scope="col">Status</th>
                    <th scope="col">Received</th>
                    <th scope="col">Documents</th>
                    {inquiries && <th scope="col">Manager opinion</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.applications.map((application) => (
                    <tr key={application.id}>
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
                        Received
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
                      {inquiries && (
                        <td>
                          <InquiryCell
                            application={application.id}
                            label={application.source_id ?? "this application"}
                            canAsk={inquiries.can_ask}
                            inquiries={inquiries.inquiries.filter(
                              (inquiry) =>
                                inquiry.application_id === application.id,
                            )}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Frame>
  );
}
