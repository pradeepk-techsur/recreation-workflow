import "server-only";

import { notFound, redirect } from "next/navigation";
import type { OperationalRole } from "@/lib/domain";
import { recordAccessEvent } from "@/server/database";
import { getSession } from "@/server/session";

export async function requireVisitorPage(reservationId?: string) {
  const session = await getSession();
  if (!session || session.kind !== "visitor") {
    recordAccessEvent({
      actorId: "anonymous",
      actorType: "VISITOR",
      eventType: "UNAUTHORIZED_ACCESS_ATTEMPT",
      result: "DENIED",
      entityId: reservationId ?? "visitor-reservation",
      reason: "A reservation-scoped visitor session is required.",
    });
    redirect("/");
  }
  if (reservationId && session.reservationId !== reservationId) {
    recordAccessEvent({
      actorId: session.visitorId,
      actorType: "VISITOR",
      eventType: "UNAUTHORIZED_ACCESS_ATTEMPT",
      result: "DENIED",
      entityId: reservationId,
      reason: "Visitor session is scoped to a different reservation.",
    });
    notFound();
  }
  return session;
}

export async function requireOperationalPage(allowedRoles?: OperationalRole[]) {
  const session = await getSession();
  if (!session || session.kind !== "operational") {
    recordAccessEvent({
      actorId: "anonymous",
      actorType: "OPERATIONAL_USER",
      eventType: "UNAUTHORIZED_ACCESS_ATTEMPT",
      result: "DENIED",
      entityId: "operational-page",
      reason: "An operational session is required.",
    });
    redirect("/sign-in");
  }
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    recordAccessEvent({
      actorId: session.accountId,
      actorType: session.role.toUpperCase(),
      eventType: "UNAUTHORIZED_ACCESS_ATTEMPT",
      result: "DENIED",
      reason: "Role is not authorized for this operational page.",
    });
    redirect("/access-denied");
  }
  return session;
}
