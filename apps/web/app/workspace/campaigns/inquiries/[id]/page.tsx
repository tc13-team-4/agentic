import "../../campaigns.css";
import { EmptyState } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, read } from "../../../audit/api";
import { Frame } from "../../../audit/frame";
import { InquiryReply, InquiryThread } from "../../inquiry";

const received = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "Africa/Algiers",
});

/** One question about one application, opened from the manager's inbox. */
export default async function InquiryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const api = await auditApi();
  const result = /^[0-9a-f-]{36}$/i.test(id)
    ? await read(api.GET("/v1/inquiries/{id}", { params: { path: { id } } }))
    : { status: 404 };
  const data = "data" in result ? result.data : null;
  const status = "status" in result ? result.status : 503;
  return (
    <Frame>
      <Link
        className="audit-link mb-6 inline-flex items-center gap-2"
        href="/workspace?view=inbox"
      >
        <ArrowLeft size={16} />
        Inbox
      </Link>
      {!data ? (
        <>
          <h1>Second opinion</h1>
          <div role="status">
            {status === 503 ? (
              <EmptyState title="Question unavailable">
                Refresh to try again shortly.
              </EmptyState>
            ) : (
              <EmptyState title="Question not available">
                It is not addressed to you, or it does not exist.
              </EmptyState>
            )}
          </div>
        </>
      ) : (
        <>
          <h1>
            Second opinion on {data.application.source_id ?? "an application"}
          </h1>
          <p className="campaign-meta">
            {data.campaign.title} · {data.campaign.reference} · Profile V
            {data.application.profile_version} · Received{" "}
            {received.format(new Date(data.application.received_at))}
            {data.application.candidate && ` · ${data.application.candidate}`}
            {data.application.incomplete && (
              <span className="campaign-flag">Incomplete</span>
            )}
          </p>
          <section aria-labelledby="documents" className="mb-6">
            <h2 id="documents" className="mb-2 font-medium">
              Documents
            </h2>
            {data.application.documents.length ? (
              <ul className="grid gap-2">
                {data.application.documents.map((document) => (
                  <li key={document.id} className="campaign-document">
                    {document.available ? (
                      <a
                        href={`/workspace/documents/${data.application.id}/${document.id}`}
                        target="_blank"
                        rel="noopener"
                      >
                        {document.name}
                      </a>
                    ) : (
                      <span>{document.name}</span>
                    )}
                    {!document.available && (
                      <span className="campaign-flag">File missing</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-(--muted)">
                {data.can_reply
                  ? "This application has no documents."
                  : "Documents are no longer shared once the question is answered."}
              </p>
            )}
          </section>
          <section aria-labelledby="question" className="grid gap-4 max-w-2xl">
            <h2 id="question" className="font-medium">
              Question
            </h2>
            <InquiryThread inquiries={[data.inquiry]} />
            {data.can_reply && <InquiryReply id={data.inquiry.id} />}
          </section>
        </>
      )}
    </Frame>
  );
}
