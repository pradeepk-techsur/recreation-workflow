import Link from "next/link";
import { notFound } from "next/navigation";
import { CancellationForm, ExceptionRequestForm } from "@/components/forms";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { formatDateTime } from "@/lib/utils";
import { requireVisitorPage } from "@/server/access";
import { getReservation } from "@/server/database";

export default async function CancelPage({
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
  const late = new Date() > new Date(reservation.cancellation_deadline);
  return (
    <div className="vrm-container vrm-container--narrow">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow={`Step 2 of 3 · ${reservation.reservation_number}`}
        title={late ? "Request exception review" : "Review cancellation"}
        description={
          late
            ? "The cancellation deadline has passed. A manager must decide whether to approve the cancellation."
            : "Review the rule, then explicitly confirm the cancellation."
        }
      />
      <section className="vrm-panel vrm-panel--accent">
        <h2>Applicable rule</h2>
        <p>{reservation.policy_text}</p>
        <p>
          <strong>Deadline:</strong>{" "}
          {formatDateTime(
            reservation.cancellation_deadline,
            reservation.time_zone,
          )}
        </p>
      </section>
      <section className={`vrm-panel ${late ? "" : "vrm-panel--danger"}`}>
        {late ? (
          <>
            <h2>Submit for manager review</h2>
            <p>
              Submission does not cancel the reservation or release inventory.
              Site staff can view the request, but only an authorized manager
              can decide it.
            </p>
            <ExceptionRequestForm reservationId={reservation.id} />
          </>
        ) : (
          <>
            <h2>Confirm cancellation</h2>
            <p>
              A successful cancellation and inventory release occur together. If
              release fails, the cancellation is not reported as complete.
            </p>
            <CancellationForm reservationId={reservation.id} />
          </>
        )}
      </section>
      <Link href={`/reservations/${reservation.id}`}>Keep reservation</Link>
    </div>
  );
}
