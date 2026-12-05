import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import {
  displayAuditLabel,
  formatAuditValue,
  formatDateTime,
  truncateHash,
} from "@/lib/utils";
import { requireOperationalPage } from "@/server/access";
import {
  getAuditEvents,
  getAuditEventTypes,
  verifyAuditChain,
} from "@/server/database";

export const metadata = { title: "Audit history" };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    notice?: string;
    eventType?: string;
    actorType?: string;
  }>;
}) {
  const session = await requireOperationalPage([
    "site_staff",
    "authorized_manager",
    "demo_presenter",
  ]);
  const query = await searchParams;
  const events = getAuditEvents(query, session);
  const verification = verifyAuditChain();
  return (
    <div className="vrm-container">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow="Append-only, hash-chained record"
        title="Audit history"
        description="Reconstruct reminders, confirmations, cancellations, inventory release, rebooking, exceptions, and access events."
        action={
          <StatusTag status={verification.valid ? "SUCCESS" : "FAILED"} />
        }
      />
      <section className="vrm-panel vrm-panel--accent">
        <h2>
          {verification.valid
            ? "Audit chain verified"
            : "Audit chain verification failed"}
        </h2>
        <p>
          {verification.count} events checked
          {verification.brokenAt
            ? `; continuity failed at event ${verification.brokenAt}.`
            : "."}
        </p>
      </section>
      <section className="vrm-panel">
        <h2>Filter events</h2>
        <form method="get" className="vrm-filter-grid">
          <label className="vrm-field">
            <span>Event type</span>
            <select name="eventType" defaultValue={query.eventType ?? ""}>
              <option value="">All events</option>
              {getAuditEventTypes().map(({ event_type }) => (
                <option value={event_type} key={event_type}>
                  {displayAuditLabel(event_type)}
                </option>
              ))}
            </select>
          </label>
          <label className="vrm-field">
            <span>Actor type</span>
            <select name="actorType" defaultValue={query.actorType ?? ""}>
              <option value="">All actors</option>
              {[
                "SYSTEM",
                "VISITOR",
                "SITE_STAFF",
                "AUTHORIZED_MANAGER",
                "DEMO_PRESENTER",
              ].map((actorType) => (
                <option value={actorType} key={actorType}>
                  {displayAuditLabel(actorType)}
                </option>
              ))}
            </select>
          </label>
          <div className="vrm-filter-actions">
            <button className="cds--btn cds--btn--primary" type="submit">
              Apply filters
            </button>
          </div>
        </form>
      </section>
      <div className="vrm-table-wrap">
        <table className="vrm-table">
          <caption>Most recent authorized audit events</caption>
          <thead>
            <tr>
              <th scope="col">ID and time</th>
              <th scope="col">Event and outcome</th>
              <th scope="col">Actor</th>
              <th scope="col">Entity</th>
              <th scope="col">Policy</th>
              <th scope="col">Previous value</th>
              <th scope="col">New value</th>
              <th scope="col">Context</th>
              <th scope="col">Hash</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>
                  {event.id}
                  <br />
                  <small>{formatDateTime(event.occurred_at)}</small>
                </td>
                <th scope="row">
                  {displayAuditLabel(event.event_type)}
                  <br />
                  <StatusTag status={event.result} />
                </th>
                <td>
                  {event.actor_id}
                  <br />
                  <small>{displayAuditLabel(event.actor_type)}</small>
                </td>
                <td>
                  {displayAuditLabel(event.entity_type)}
                  <br />
                  <code>{event.entity_id}</code>
                </td>
                <td>{event.policy_version ?? "—"}</td>
                <td>
                  <code className="vrm-audit-value">
                    {formatAuditValue(event.previous_value)}
                  </code>
                </td>
                <td>
                  <code className="vrm-audit-value">
                    {formatAuditValue(event.new_value)}
                  </code>
                </td>
                <td>
                  <code className="vrm-audit-value">
                    {formatAuditValue(event.metadata)}
                  </code>
                </td>
                <td>
                  <code title={event.event_hash}>
                    {truncateHash(event.event_hash)}
                  </code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
