import Link from "next/link";
import { PageHeading } from "@/components/page-heading";

export default function NotFound() {
  return (
    <div className="vrm-container vrm-container--narrow">
      <PageHeading
        eyebrow="404"
        title="Page not found"
        description="The requested page is unavailable or is outside the scope of your current session."
      />
      <Link className="cds--btn cds--btn--primary" href="/">
        Return home
      </Link>
    </div>
  );
}
