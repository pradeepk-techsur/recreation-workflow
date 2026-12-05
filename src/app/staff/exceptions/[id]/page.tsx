import { notFound } from "next/navigation";
import { DetailList } from "@/components/detail-list";
import { ExceptionDecisionForm } from "@/components/forms";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import { formatDateTime } from "@/lib/utils";
import { requireOperationalPage } from "@/server/access";
import { getExceptionRequest } from "@/server/database";

export default async function ExceptionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireOperationalPage([
    "site_staff",
    "authorized_manager",
    "demo_presenter",
  ]);
  const { id } = await params;
  const exception = getExceptionRequest(id, session);
  if (!exception) notFound();
  const query = await searchParams;
  return (
    <div className="vrm-container">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow={exception.reservation_number}
        title="Cancellation exception"
        description={`${exception.location_name} · ${exception.item_name}`}
        action={<StatusTag status={exception.status} />}
      />
      <div className="vrm-grid">
        <div className="vrm-col-7 vrm-stack">
          <section className="vrm-panel">
            <h2>Request context</h2>
            <DetailList
              items={[
                {
                  term: "Visitor",
                  description: exception.masked_visitor_name,
                },
                {
                  term: "Scheduled",
                  description: formatDateTime(exception.scheduled_start),
                },
                {
                  term: "Deadline",
                  description: formatDateTime(exception.cancellation_deadline),
                },
                {
                  term: "Why normal cancellation is ineligible",
                  description: exception.eligibility_reason,
                },
                {
                  term: "Visitor note",
                  description: exception.visitor_note ?? "No note provided",
                },
                {
                  term: "Submitted",
                  description: formatDateTime(exception.submitted_at),
                },
              ]}
            />
          </section>
          <section className="vrm-panel vrm-panel--accent">
            <h2>Applicable policy version {exception.policy_version}</h2>
            <p>{exception.policy_text}</p>
          </section>
        </div>
        <aside className="vrm-col-5">
          <section className="vrm-panel">
            <h2>Manager decision</h2>
            {exception.status === "PENDING" &&
            session.role === "authorized_manager" ? (
              <ExceptionDecisionForm exceptionId={exception.id} />
            ) : exception.status === "PENDING" ? (
              <p>
                Your role can view this request but cannot approve or deny it.
              </p>
            ) : (
              <DetailList
                items={[
                  {
                    term: "Decision",
                    description: exception.status,
                  },
                  {
                    term: "Decided by",
                    description: exception.decided_by ?? "—",
                  },
                  {
                    term: "Reason",
                    description: exception.decision_reason ?? "—",
                  },
                  {
                    term: "Decided",
                    description: exception.decided_at
                      ? formatDateTime(exception.decided_at)
                      : "—",
                  },
                ]}
              />
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
