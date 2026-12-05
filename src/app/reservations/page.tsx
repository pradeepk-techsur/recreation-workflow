import { redirect } from "next/navigation";
import { getSession } from "@/server/session";

export default async function ReservationsPage() {
  const session = await getSession();
  if (session?.kind === "visitor") {
    redirect(`/reservations/${session.reservationId}`);
  }
  redirect("/");
}
