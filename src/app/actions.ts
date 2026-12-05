"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  getDemoAccount,
  getReservationForLookup,
  recordAccessEvent,
  resetDemoDatabase,
} from "@/server/database";
import {
  clearSession,
  requireOperationalSession,
  requireVisitorSession,
  setOperationalSession,
  setVisitorSession,
} from "@/server/session";
import {
  cancelReservation,
  confirmReservation,
  decideException,
  rebookAvailableSlot,
  retryReminder,
  runReminderJob,
  setNotificationFailureMode,
  submitExceptionRequest,
} from "@/server/workflows";

function text(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function safeError(error: unknown) {
  if (error instanceof z.ZodError) {
    return error.issues[0]?.message ?? "Check the information and try again.";
  }
  return error instanceof Error
    ? error.message
    : "The request could not be completed.";
}

function withMessage(path: string, type: "error" | "notice", message: string) {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}${type}=${encodeURIComponent(message)}`;
}

export async function lookupReservationAction(formData: FormData) {
  const input = z
    .object({
      reservationNumber: z.string().min(1),
      verificationValue: z.string().min(1),
    })
    .parse({
      reservationNumber: text(formData, "reservationNumber"),
      verificationValue: text(formData, "verificationValue"),
    });
  const reservation = getReservationForLookup(
    input.reservationNumber,
    input.verificationValue,
  );
  if (!reservation) {
    recordAccessEvent({
      actorId: "anonymous",
      actorType: "VISITOR",
      eventType: "RESERVATION_LOOKUP_FAILED",
      result: "DENIED",
      entityId: "reservation-lookup",
      reason: "Reservation number and verification value did not match.",
    });
    redirect(
      withMessage(
        "/",
        "error",
        "We could not verify that reservation. Check both values and try again.",
      ),
    );
  }
  await setVisitorSession({
    reservationId: reservation.id,
    visitorId: reservation.visitor_id,
    displayName: reservation.visitor_name,
  });
  recordAccessEvent({
    actorId: reservation.visitor_id,
    actorType: "VISITOR",
    eventType: "RESERVATION_LOOKUP_SUCCEEDED",
    result: "SUCCESS",
    entityId: reservation.id,
    locationId: reservation.location_id,
  });
  redirect(`/reservations/${reservation.id}`);
}

export async function operationalSignInAction(formData: FormData) {
  const accountId = z
    .string()
    .min(1, "Choose an account.")
    .parse(text(formData, "accountId"));
  const account = getDemoAccount(accountId);
  if (!account) {
    recordAccessEvent({
      actorId: "anonymous",
      actorType: "OPERATIONAL_USER",
      eventType: "SIGN_IN_FAILED",
      result: "DENIED",
      reason: "Invalid account.",
    });
    redirect(
      withMessage("/sign-in", "error", "The account could not be verified."),
    );
  }
  await setOperationalSession({
    accountId: account.id,
    role: account.role,
    displayName: account.display_name,
    locationIds: account.location_ids,
  });
  recordAccessEvent({
    actorId: account.id,
    actorType: account.role.toUpperCase(),
    eventType: "SIGN_IN_SUCCEEDED",
    result: "SUCCESS",
  });
  redirect(account.role === "demo_presenter" ? "/presenter" : "/staff");
}

export async function signOutAction() {
  await clearSession();
  redirect("/");
}

export async function confirmReservationAction(formData: FormData) {
  const session = await requireVisitorSession();
  const reservationId = z
    .string()
    .min(1)
    .parse(text(formData, "reservationId"));
  try {
    confirmReservation(reservationId, session);
  } catch (error) {
    redirect(
      withMessage(`/reservations/${reservationId}`, "error", safeError(error)),
    );
  }
  revalidatePath("/", "layout");
  redirect(
    withMessage(
      `/reservations/${reservationId}/confirmation`,
      "notice",
      "Reservation confirmed. The confirmation notification was recorded.",
    ),
  );
}

export async function cancelReservationAction(formData: FormData) {
  const session = await requireVisitorSession();
  const input = z
    .object({
      reservationId: z.string().min(1),
      acknowledged: z.literal("yes", {
        error: "Confirm that you want to cancel this reservation.",
      }),
    })
    .parse({
      reservationId: text(formData, "reservationId"),
      acknowledged: text(formData, "acknowledged"),
    });
  let confirmationNumber = "";
  try {
    confirmationNumber = cancelReservation(
      input.reservationId,
      true,
      session,
    ).confirmationNumber;
  } catch (error) {
    redirect(
      withMessage(
        `/reservations/${input.reservationId}/cancel`,
        "error",
        safeError(error),
      ),
    );
  }
  revalidatePath("/", "layout");
  redirect(
    `/reservations/${input.reservationId}/cancel/result?confirmation=${encodeURIComponent(confirmationNumber)}`,
  );
}

export async function submitExceptionAction(formData: FormData) {
  const session = await requireVisitorSession();
  const input = z
    .object({
      reservationId: z.string().min(1),
      visitorNote: z.enum([
        "Schedule change.",
        "Transportation issue.",
        "Other circumstance.",
      ]),
    })
    .parse({
      reservationId: text(formData, "reservationId"),
      visitorNote: text(formData, "visitorNote"),
    });
  try {
    submitExceptionRequest(input.reservationId, input.visitorNote, session);
  } catch (error) {
    redirect(
      withMessage(
        `/reservations/${input.reservationId}/cancel`,
        "error",
        safeError(error),
      ),
    );
  }
  revalidatePath("/", "layout");
  redirect(
    withMessage(
      `/reservations/${input.reservationId}`,
      "notice",
      "Exception review requested. An authorized manager must decide it.",
    ),
  );
}

export async function rebookSlotAction(formData: FormData) {
  const slotId = z.string().min(1).parse(text(formData, "slotId"));
  let result: ReturnType<typeof rebookAvailableSlot>;
  try {
    result = rebookAvailableSlot(slotId);
  } catch (error) {
    redirect(withMessage("/availability", "error", safeError(error)));
  }
  await setVisitorSession({
    reservationId: result.reservationId,
    visitorId: result.visitorId,
    displayName: result.displayName,
  });
  revalidatePath("/", "layout");
  redirect(
    withMessage(
      `/reservations/${result.reservationId}/confirmation`,
      "notice",
      `Rebooking complete. Confirmation ${result.reservationNumber}.`,
    ),
  );
}

export async function decideExceptionAction(formData: FormData) {
  const session = await requireOperationalSession(["authorized_manager"]);
  const input = z
    .object({
      exceptionId: z.string().min(1),
      decision: z.enum(["APPROVED", "DENIED"]),
      reason: z.enum(
        [
          "Documented operational exception.",
          "Policy criteria were not met.",
          "Approved under exception criteria.",
        ],
        { error: "Choose a decision reason." },
      ),
    })
    .parse({
      exceptionId: text(formData, "exceptionId"),
      decision: text(formData, "decision"),
      reason: text(formData, "reason"),
    });
  try {
    decideException(input.exceptionId, input.decision, input.reason, session);
  } catch (error) {
    redirect(
      withMessage(
        `/staff/exceptions/${input.exceptionId}`,
        "error",
        safeError(error),
      ),
    );
  }
  revalidatePath("/", "layout");
  redirect(
    withMessage(
      "/staff/exceptions",
      "notice",
      `Exception ${input.decision.toLowerCase()} with a recorded reason.`,
    ),
  );
}

export async function retryReminderAction(formData: FormData) {
  const session = await requireOperationalSession([
    "site_staff",
    "authorized_manager",
  ]);
  const reminderId = z.string().min(1).parse(text(formData, "reminderId"));
  try {
    retryReminder(reminderId, session);
  } catch (error) {
    redirect(withMessage("/staff", "error", safeError(error)));
  }
  revalidatePath("/staff");
  redirect(withMessage("/staff", "notice", "Reminder retried."));
}

export async function runReminderJobAction() {
  const session = await requireOperationalSession(["demo_presenter"]);
  const count = runReminderJob(session);
  revalidatePath("/", "layout");
  redirect(
    withMessage(
      "/presenter",
      "notice",
      `${count} scheduled reminder${count === 1 ? "" : "s"} processed.`,
    ),
  );
}

export async function setNotificationFailureAction(formData: FormData) {
  const session = await requireOperationalSession(["demo_presenter"]);
  const enabled = text(formData, "enabled") === "true";
  setNotificationFailureMode(enabled, session);
  revalidatePath("/presenter");
  redirect(
    withMessage(
      "/presenter",
      "notice",
      enabled
        ? "Notification delivery paused."
        : "Notification delivery resumed.",
    ),
  );
}

export async function resetDemoAction() {
  await requireOperationalSession(["demo_presenter"]);
  resetDemoDatabase();
  revalidatePath("/", "layout");
  redirect(
    withMessage("/presenter", "notice", "Reservation records were restored."),
  );
}
