import { OperationalSignInForm } from "@/components/forms";
import { MessageBanner } from "@/components/message-banner";
import { PageHeading } from "@/components/page-heading";
import { getDemoAccounts } from "@/server/database";

export const metadata = { title: "Operational sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const query = await searchParams;
  return (
    <div className="vrm-container vrm-container--narrow">
      <MessageBanner error={query.error} notice={query.notice} />
      <PageHeading
        eyebrow="Secure access"
        title="Operational sign in"
        description="Choose an account. Role and location authorization are enforced by every operational action."
      />
      <section className="vrm-panel vrm-panel--accent">
        <OperationalSignInForm accounts={getDemoAccounts()} />
      </section>
    </div>
  );
}
