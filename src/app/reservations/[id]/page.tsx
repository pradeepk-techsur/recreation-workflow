import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmationForm } from "@/components/forms";
import { DetailList } from "@/components/detail-list";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import { formatDateTime } from "@/lib/utils";
import { requireVisitorPage } from "@/server/access";
import { getReservation } from "@/server/database";

export default async function ReservationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { id } = await params;
  await requireVisitorPage(id);
  const reservation = getReservation(id);
  if (!reservation) notFound();
  const query = await searchParams;
  const active = ["UNCONFIRMED", "CONFIRMED"].includes(reservation.status);
  const late =
    new Date() > new Date(reservation.cancellation_deadline) && active;

  return (
    <div className="vrm-container">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow={reservation.reservation_number}
        title={reservation.item_name}
        description={`${reservation.location_name} · ${reservation.location_region}`}
        action={<StatusTag status={reservation.status} />}
      />
      <div className="vrm-grid">
        <div className="vrm-col-8 vrm-stack">
          <section className="vrm-panel" aria-labelledby="details-heading">
            <h2 id="details-heading">Reservation details</h2>
            <DetailList
              items={[
                {
                  term: "Date and time",
                  description: formatDateTime(
                    reservation.scheduled_start,
                    reservation.time_zone,
                  ),
                },
                {
                  term: "Location",
                  description: reservation.location_name,
                },
                { term: "Reserved item", description: reservation.item_name },
                { term: "Party size", description: reservation.party_size },
                {
                  term: "Cancellation deadline",
                  description: formatDateTime(
                    reservation.cancellation_deadline,
                    reservation.time_zone,
                  ),
                },
                {
                  term: "Reminder",
                  description: reservation.reminder_status ? (
                    <StatusTag status={reservation.reminder_status} />
                  ) : (
                    "Not scheduled"
                  ),
                },
              ]}
            />
          </section>
          <section
            className="vrm-panel vrm-panel--accent"
            aria-labelledby="policy-heading"
          >
            <h2 id="policy-heading">Cancellation policy</h2>
            <p>
              <strong>
                {reservation.policy_name}, version {reservation.policy_version}
              </strong>
            </p>
            <p>{reservation.policy_text}</p>
            {late && (
              <p className="vrm-callout">
                The deadline has passed. Cancellation requires an authorized
                manager to approve an exception.
              </p>
            )}
          </section>
        </div>
        <aside className="vrm-col-4">
          <section className="vrm-panel" aria-labelledby="actions-heading">
            <h2 id="actions-heading">Reservation actions</h2>
            <div className="vrm-stack">
              {reservation.status === "UNCONFIRMED" && (
                <ConfirmationForm reservationId={reservation.id} />
              )}
              {active && (
                <Link
                  className="cds--btn cds--btn--danger--tertiary"
                  href={`/reservations/${reservation.id}/cancel`}
                >
                  {late
                    ? "Request cancellation exception"
                    : "Cancel reservation"}
                </Link>
              )}
              {reservation.status === "EXCEPTION_REVIEW" && (
                <p>
                  This reservation is awaiting an authorized manager’s decision.
                </p>
              )}
              {reservation.status === "CANCELLED" && (
                <>
                  <p>
                    Cancellation confirmation{" "}
                    <strong>{reservation.cancellation_confirmation}</strong>
                  </p>
                  <Link
                    className="cds--btn cds--btn--secondary"
                    href="/availability"
                  >
                    View available inventory
                  </Link>
                </>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
