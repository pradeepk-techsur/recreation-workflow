import { redirect } from "next/navigation";
import {
  getReservationBySecureToken,
  recordAccessEvent,
} from "@/server/database";
import { setVisitorSession } from "@/server/session";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const reservation = getReservationBySecureToken(token);
  if (!reservation) {
    recordAccessEvent({
      actorId: "anonymous",
      actorType: "VISITOR",
      eventType: "SECURE_LINK_FAILED",
      result: "DENIED",
      entityId: "secure-link",
      reason: "Opaque access token did not match.",
    });
    redirect("/?error=The%20secure%20link%20could%20not%20be%20verified.");
  }
  await setVisitorSession({
    reservationId: reservation.id,
    visitorId: reservation.visitor_id,
    displayName: reservation.visitor_name,
  });
  recordAccessEvent({
    actorId: reservation.visitor_id,
    actorType: "VISITOR",
    eventType: "SECURE_LINK_SUCCEEDED",
    result: "SUCCESS",
    entityId: reservation.id,
    locationId: reservation.location_id,
  });
  redirect(`/reservations/${reservation.id}`);
}
