import Link from "next/link";
import { retryReminderAction } from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import { SubmitButton } from "@/components/submit-button";
import { formatDateTime } from "@/lib/utils";
import { requireOperationalPage } from "@/server/access";
import { getLocations, getStaffDashboard } from "@/server/database";

export const metadata = { title: "Operations" };

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    notice?: string;
    from?: string;
    to?: string;
    location?: string;
    reservationStatus?: string;
    reminderStatus?: string;
    inventoryStatus?: string;
    exceptionStatus?: string;
  }>;
}) {
  const session = await requireOperationalPage([
    "site_staff",
    "authorized_manager",
    "demo_presenter",
  ]);
  const query = await searchParams;
  const dashboard = getStaffDashboard(query, session);
  const locations = getLocations().filter((location) =>
    session.locationIds.includes(location.id),
  );
  const metrics = [
    ["Total", dashboard.metrics.total],
    ["Unconfirmed", dashboard.metrics.unconfirmed],
    ["Confirmed", dashboard.metrics.confirmed],
    ["Cancelled", dashboard.metrics.cancelled],
    ["Available", dashboard.metrics.available],
    ["Rebooked", dashboard.metrics.rebooked],
    ["Reminder failures", dashboard.metrics.failed_reminders],
    ["Exceptions", dashboard.metrics.pending_exceptions],
  ];

  return (
    <div className="vrm-container">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow="Authenticated operational view"
        title="Reservation operations"
        description="Review reminder, reservation, inventory, rebooking, and exception state for your authorized locations."
        action={
          <Link
            className="cds--btn cds--btn--secondary"
            href="/staff/exceptions"
          >
            Review exceptions
          </Link>
        }
      />
      <div className="vrm-stat-grid">
        {metrics.map(([label, value]) => (
          <div className="vrm-stat" key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <section className="vrm-panel" aria-labelledby="filter-heading">
        <h2 id="filter-heading">Filter reservations</h2>
        <form method="get" className="vrm-filter-grid">
          <label className="vrm-field">
            <span>Date from</span>
            <input type="date" name="from" defaultValue={query.from} />
          </label>
          <label className="vrm-field">
            <span>Date through</span>
            <input type="date" name="to" defaultValue={query.to} />
          </label>
          <label className="vrm-field">
            <span>Location</span>
            <select name="location" defaultValue={query.location ?? ""}>
              <option value="">All authorized locations</option>
              {locations.map((location) => (
                <option value={location.id} key={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
          </label>
          <label className="vrm-field">
            <span>Reservation status</span>
            <select
              name="reservationStatus"
              defaultValue={query.reservationStatus ?? ""}
            >
              <option value="">All statuses</option>
              {[
                "UNCONFIRMED",
                "CONFIRMED",
                "EXCEPTION_REVIEW",
                "CANCELLED",
                "COMPLETED",
                "NO_SHOW",
              ].map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="vrm-field">
            <span>Reminder status</span>
            <select
              name="reminderStatus"
              defaultValue={query.reminderStatus ?? ""}
            >
              <option value="">All statuses</option>
              {["SCHEDULED", "SENT", "DELIVERED", "FAILED"].map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="vrm-field">
            <span>Inventory status</span>
            <select
              name="inventoryStatus"
              defaultValue={query.inventoryStatus ?? ""}
            >
              <option value="">All statuses</option>
              {["RESERVED", "AVAILABLE", "REBOOKED", "UNAVAILABLE"].map(
                (status) => (
                  <option key={status}>{status}</option>
                ),
              )}
            </select>
          </label>
          <label className="vrm-field">
            <span>Exception status</span>
            <select
              name="exceptionStatus"
              defaultValue={query.exceptionStatus ?? ""}
            >
              <option value="">All statuses</option>
              {["PENDING", "APPROVED", "DENIED"].map((status) => (
                <option key={status}>{status}</option>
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
          <caption>
            {dashboard.reservations.length} reservation
            {dashboard.reservations.length === 1 ? "" : "s"} shown
          </caption>
          <thead>
            <tr>
              <th scope="col">Reservation</th>
              <th scope="col">Visitor</th>
              <th scope="col">Location and item</th>
              <th scope="col">Scheduled</th>
              <th scope="col">Reservation</th>
              <th scope="col">Reminder</th>
              <th scope="col">Action message</th>
              <th scope="col">Inventory</th>
              <th scope="col">Rebooking</th>
              <th scope="col">Exception</th>
            </tr>
          </thead>
          <tbody>
            {dashboard.reservations.map((reservation) => (
              <tr key={reservation.id}>
                <th scope="row">{reservation.reservation_number}</th>
                <td>
                  {reservation.masked_visitor_name}
                  <br />
                  <small>{reservation.masked_visitor_email}</small>
                </td>
                <td>
                  {reservation.location_name}
                  <br />
                  {reservation.item_name}
                </td>
                <td>
                  {formatDateTime(
                    reservation.scheduled_start,
                    reservation.time_zone,
                  )}
                </td>
                <td>
                  <StatusTag status={reservation.status} />
                </td>
                <td>
                  <StatusTag status={reservation.reminder_status} />
                  {reservation.reminder_status === "FAILED" &&
                    reservation.reminder_id &&
                    session.role !== "demo_presenter" && (
                      <form action={retryReminderAction}>
                        <input
                          type="hidden"
                          name="reminderId"
                          value={reservation.reminder_id}
                        />
                        <SubmitButton kind="ghost" pendingLabel="Retrying…">
                          Retry
                        </SubmitButton>
                      </form>
                    )}
                </td>
                <td>
                  {reservation.action_notification_status ? (
                    <>
                      <StatusTag
                        status={reservation.action_notification_status}
                      />
                      <br />
                      <small>
                        {reservation.action_notification_purpose
                          ?.replaceAll("_", " ")
                          .toLowerCase()}
                        {reservation.action_notification_failure_reason
                          ? ` · ${reservation.action_notification_failure_reason}`
                          : ""}
                      </small>
                    </>
                  ) : (
                    "Not sent"
                  )}
                </td>
                <td>
                  <StatusTag status={reservation.inventory_status} />
                </td>
                <td>
                  {reservation.source_reservation_number
                    ? `Rebooked from ${reservation.source_reservation_number}`
                    : reservation.replacement_reservation_number
                      ? `Rebooked as ${reservation.replacement_reservation_number}`
                      : "—"}
                </td>
                <td>
                  <StatusTag status={reservation.exception_status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
