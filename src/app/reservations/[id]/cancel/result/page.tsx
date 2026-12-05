import Link from "next/link";
import { notFound } from "next/navigation";
import { DetailList } from "@/components/detail-list";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import { requireVisitorPage } from "@/server/access";
import { getReservation } from "@/server/database";

export default async function CancellationResultPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ confirmation?: string }>;
}) {
  const { id } = await params;
  await requireVisitorPage(id);
  const reservation = getReservation(id);
  if (!reservation) notFound();
  const query = await searchParams;
  return (
    <div className="vrm-container vrm-container--narrow">
      <PageHeading
        eyebrow="Step 3 of 3 · Action confirmation"
        title="Reservation cancelled and inventory released"
        description="Both state changes committed as one controlled transaction."
        action={<StatusTag status={reservation.status} />}
      />
      <section className="vrm-panel vrm-panel--accent" aria-live="polite">
        <DetailList
          items={[
            {
              term: "Cancellation confirmation",
              description:
                query.confirmation ??
                reservation.cancellation_confirmation ??
                "Recorded",
            },
            {
              term: "Reservation number",
              description: reservation.reservation_number,
            },
            { term: "Reservation status", description: reservation.status },
            {
              term: "Inventory status",
              description: reservation.inventory_status,
            },
            {
              term: "Policy version",
              description: reservation.policy_version,
            },
            {
              term: "Notification",
              description: "Cancellation notification recorded",
            },
          ]}
        />
      </section>
      <div className="vrm-actions">
        <Link className="cds--btn cds--btn--primary" href="/availability">
          View released inventory
        </Link>
        <Link
          className="cds--btn cds--btn--secondary"
          href={`/reservations/${reservation.id}`}
        >
          View cancelled reservation
        </Link>
      </div>
    </div>
  );
}
