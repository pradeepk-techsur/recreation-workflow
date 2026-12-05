import {
  resetDemoAction,
  runReminderJobAction,
  setNotificationFailureAction,
} from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { SubmitButton } from "@/components/submit-button";
import { requireOperationalPage } from "@/server/access";
import { getDemoState, getOverviewMetrics } from "@/server/database";

export const metadata = { title: "Administration" };

export default async function PresenterPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  await requireOperationalPage(["demo_presenter"]);
  const query = await searchParams;
  const metrics = getOverviewMetrics();
  const failureMode = getDemoState("notification_failure") === "true";
  return (
    <div className="vrm-container">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow="System operations"
        title="Administration"
        description="Manage reservation records and notification processing."
      />
      <div className="vrm-grid">
        <div className="vrm-col-7 vrm-stack">
          <section className="vrm-panel vrm-panel--accent">
            <h2>Notification processing</h2>
            <p>
              Delivery status:{" "}
              <strong>{failureMode ? "Paused" : "Active"}</strong>
            </p>
            <p>
              Pause outbound notification processing during maintenance, or
              process reminders that are currently due.
            </p>
            <div className="vrm-actions">
              <form action={setNotificationFailureAction}>
                <input
                  type="hidden"
                  name="enabled"
                  value={failureMode ? "false" : "true"}
                />
                <SubmitButton kind="tertiary" pendingLabel="Updating…">
                  {failureMode
                    ? "Resume notification delivery"
                    : "Pause notification delivery"}
                </SubmitButton>
              </form>
              <form action={runReminderJobAction}>
                <SubmitButton kind="primary" pendingLabel="Processing…">
                  Process due reminders
                </SubmitButton>
              </form>
            </div>
          </section>
        </div>
        <aside className="vrm-col-5 vrm-stack">
          <section className="vrm-panel vrm-panel--danger">
            <h2>Data recovery</h2>
            <p>
              Restore reservation and audit records to the configured recovery
              point. Current changes will be removed.
            </p>
            <form action={resetDemoAction}>
              <SubmitButton kind="danger" pendingLabel="Resetting…">
                Restore reservation records
              </SubmitButton>
            </form>
          </section>
          <section className="vrm-panel">
            <h2>Current state</h2>
            <ul>
              <li>{metrics.unconfirmed} unconfirmed</li>
              <li>{metrics.cancelled} cancelled</li>
              <li>{metrics.available} available inventory slots</li>
              <li>{metrics.rebooked} rebooked inventory slots</li>
              <li>{metrics.pending_exceptions} pending exceptions</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
