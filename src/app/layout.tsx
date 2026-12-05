import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { getSession } from "@/server/session";
import "@carbon/styles/css/styles.css";
import "./globals.scss";

export const metadata: Metadata = {
  title: {
    default: "Visitor Reservation Management",
    template: "%s · VRM",
  },
  description:
    "Reservation reminders, cancellation, inventory release, rebooking, exception governance, and audit.",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  return (
    <html lang="en">
      <body>
        <AppShell session={session} />
        <main id="main-content">{children}</main>
        <footer className="vrm-footer">
          <div className="vrm-footer-inner">
            <p>
              <strong>Visitor Reservation Management</strong> · Reservation
              recovery and operations
            </p>
            <p>
              {session?.kind === "operational" ? (
                <Link href="/audit">Audit history</Link>
              ) : (
                <Link href="/sign-in">Operational sign in</Link>
              )}
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
