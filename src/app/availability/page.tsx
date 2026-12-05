import { RebookForm } from "@/components/forms";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { StatusTag } from "@/components/status-tag";
import { formatDateTime } from "@/lib/utils";
import { getAvailableSlots } from "@/server/database";

export const metadata = { title: "Available inventory" };

export default async function AvailabilityPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const query = await searchParams;
  const slots = getAvailableSlots();
  return (
    <div className="vrm-container">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow="Reservation availability"
        title="Available inventory"
        description="Inventory appears here automatically after a successful cancellation. Rebooking creates a new reservation without reopening the original."
        action={<StatusTag status="AVAILABLE" />}
      />
      {slots.length === 0 ? (
        <section className="vrm-panel">
          <h2>No inventory is currently available</h2>
          <p>Cancel reservation RES-1042 to release its single kayak.</p>
        </section>
      ) : (
        <div className="vrm-card-grid">
          {slots.map((slot) => (
            <article className="vrm-card" key={slot.id}>
              <div className="vrm-stack">
                <div className="vrm-card-header">
                  <h2>{slot.item_name}</h2>
                  <StatusTag status={slot.status} />
                </div>
                <p>
                  <strong>{slot.location_name}</strong>
                  <br />
                  {slot.location_region}
                </p>
                <p>{formatDateTime(slot.scheduled_start)}</p>
                <p>
                  Capacity {slot.item_capacity} · Released from{" "}
                  {slot.source_reservation_number}
                </p>
              </div>
              <RebookForm slotId={slot.id} itemName={slot.item_name} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
