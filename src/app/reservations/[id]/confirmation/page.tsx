import Link from "next/link";
import { notFound } from "next/navigation";
import { DetailList } from "@/components/detail-list";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import { formatDateTime } from "@/lib/utils";
import { requireVisitorPage } from "@/server/access";
import { getReservation } from "@/server/database";

export default async function ConfirmationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { id } = await params;
  await requireVisitorPage(id);
  const reservation = getReservation(id);
  if (!reservation) notFound();
  const query = await searchParams;
  return (
    <div className="vrm-container vrm-container--narrow">
      <MessageBanner notice={query.notice} error={query.error} />
      <PageHeading
        eyebrow="Action confirmation"
        title="Reservation complete"
        description="The reservation state changed successfully and the notification outcome was recorded."
        action={<StatusTag status={reservation.status} />}
      />
      <section className="vrm-panel vrm-panel--accent" aria-live="polite">
        <DetailList
          items={[
            {
              term: "Reservation number",
              description: reservation.reservation_number,
            },
            { term: "Reserved item", description: reservation.item_name },
            { term: "Location", description: reservation.location_name },
            {
              term: "Date and time",
              description: formatDateTime(
                reservation.scheduled_start,
                reservation.time_zone,
              ),
            },
            { term: "Current status", description: reservation.status },
            {
              term: "Confirmation channel",
              description: reservation.confirmation_channel ?? "Not applicable",
            },
          ]}
        />
      </section>
      <div className="vrm-actions">
        <Link
          className="cds--btn cds--btn--primary"
          href={`/reservations/${reservation.id}`}
        >
          View reservation
        </Link>
        <Link className="cds--btn cds--btn--secondary" href="/availability">
          View available inventory
        </Link>
      </div>
    </div>
  );
}
