import Link from "next/link";
import { PageHeading } from "@/components/page-heading";

export const metadata = { title: "Access denied" };

export default function AccessDeniedPage() {
  return (
    <div className="vrm-container vrm-container--narrow">
      <PageHeading
        eyebrow="Authorization"
        title="Access denied"
        description="Your role is not authorized for this page or action. The access attempt was recorded."
      />
      <Link className="cds--btn cds--btn--primary" href="/">
        Return home
      </Link>
    </div>
  );
}
