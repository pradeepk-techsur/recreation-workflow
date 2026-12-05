import Link from "next/link";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import { formatDateTime } from "@/lib/utils";
import { requireOperationalPage } from "@/server/access";
import { getExceptionRequests } from "@/server/database";

export const metadata = { title: "Exception review" };

export default async function ExceptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireOperationalPage([
    "site_staff",
    "authorized_manager",
    "demo_presenter",
  ]);
  const query = await searchParams;
  const exceptions = getExceptionRequests(session);
  return (
    <div className="vrm-container">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow="Policy governance"
        title="Exception review"
        description={
          session.role === "authorized_manager"
            ? "Review context and record an approval or denial with a required reason."
            : "You can review exception status. Only an authorized manager can decide a request."
        }
      />
      <div className="vrm-table-wrap">
        <table className="vrm-table">
          <caption>Cancellation policy exception requests</caption>
          <thead>
            <tr>
              <th scope="col">Reservation</th>
              <th scope="col">Visitor</th>
              <th scope="col">Location and item</th>
              <th scope="col">Scheduled</th>
              <th scope="col">Reason for review</th>
              <th scope="col">Status</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {exceptions.map((exception) => (
              <tr key={exception.id}>
                <th scope="row">{exception.reservation_number}</th>
                <td>{exception.masked_visitor_name}</td>
                <td>
                  {exception.location_name}
                  <br />
                  {exception.item_name}
                </td>
                <td>{formatDateTime(exception.scheduled_start)}</td>
                <td>{exception.eligibility_reason}</td>
                <td>
                  <StatusTag status={exception.status} />
                </td>
                <td>
                  <Link href={`/staff/exceptions/${exception.id}`}>
                    Review request
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
