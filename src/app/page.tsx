import Link from "next/link";
import { LookupForm } from "@/components/forms";
import { MessageBanner } from "@/components/message-banner";
import { getSession } from "@/server/session";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const query = await searchParams;
  const session = await getSession();
  return (
    <>
      <section className="vrm-container">
        <MessageBanner error={query.error} notice={query.notice} />
        <div className="vrm-grid">
          <div className="vrm-col-7">
            <p className="vrm-eyebrow">Visitor services</p>
            <h1>
              Make upcoming reservations available to the people who will use
              them.
            </h1>
            <p className="vrm-lead">
              Review a reservation, confirm your plans, or cancel before the
              deadline so the inventory can be rebooked immediately.
            </p>
          </div>
          <div className="vrm-col-5">
            <section
              className="vrm-panel vrm-panel--accent"
              aria-labelledby="lookup-title"
            >
              <h2 id="lookup-title">Open your reservation</h2>
              <p>
                Enter both values. The same message is shown for every
                unsuccessful lookup.
              </p>
              <LookupForm />
            </section>
          </div>
        </div>
      </section>
      <section className="vrm-container">
        <div className="vrm-card-grid">
          <article className="vrm-card">
            <div>
              <p className="vrm-eyebrow">Recovery loop</p>
              <h2>Released inventory</h2>
              <p>
                See inventory made available through a completed cancellation
                and book it as another visitor.
              </p>
            </div>
            <Link className="cds--btn cds--btn--secondary" href="/availability">
              View available inventory
            </Link>
          </article>
          <article className="vrm-card">
            <div>
              <p className="vrm-eyebrow">Operational access</p>
              <h2>Staff and manager tools</h2>
              <p>
                Review reservation status, reminders, released inventory, policy
                exceptions, and the complete audit trail.
              </p>
            </div>
            <Link className="cds--btn cds--btn--tertiary" href="/sign-in">
              Operational sign in
            </Link>
          </article>
        </div>
        {session?.kind === "visitor" && (
          <p className="vrm-actions">
            Current visitor session: <strong>{session.displayName}</strong>
            <Link href={`/reservations/${session.reservationId}`}>
              Continue to reservation
            </Link>
          </p>
        )}
      </section>
    </>
  );
}
