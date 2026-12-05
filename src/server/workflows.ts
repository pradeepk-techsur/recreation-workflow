import "server-only";

import type Database from "better-sqlite3";
import type {
  DemoSession,
  OperationalSession,
  VisitorSession,
} from "@/lib/domain";
import {
  appendAudit,
  database,
  getDemoState,
  getReservation,
  hashLookupValue,
  newCancellationNumber,
  newReservationNumber,
  randomId,
  setDemoState,
  type ReservationDetail,
} from "@/server/database";

function actor(session: DemoSession) {
  return session.kind === "visitor"
    ? { id: session.visitorId, type: "VISITOR" }
    : { id: session.accountId, type: session.role.toUpperCase() };
}

function requireVisitorOwnership(
  reservation: ReservationDetail,
  session: VisitorSession,
) {
  if (
    session.reservationId !== reservation.id ||
    session.visitorId !== reservation.visitor_id
  ) {
    appendAudit(database, {
      actorId: session.visitorId,
      actorType: "VISITOR",
      eventType: "UNAUTHORIZED_ACCESS_ATTEMPT",
      entityType: "RESERVATION",
      entityId: reservation.id,
      locationId: reservation.location_id,
      previousValue: null,
      newValue: null,
      policyVersion: null,
      result: "DENIED",
      metadata: { reason: "Visitor ownership check failed." },
    });
    throw new Error("You are not authorized to use this reservation.");
  }
}

function createActionNotification(
  reservation: ReservationDetail,
  purpose: "CONFIRMATION" | "CANCELLATION" | "EXCEPTION_DECISION",
) {
  const now = new Date().toISOString();
  const failed = getDemoState("notification_failure") === "true";
  const id = randomId("notification");
  database
    .prepare(
      `
      INSERT INTO action_notifications (
        id, reservation_id, purpose, channel, status, created_at,
        sent_at, failure_reason
      ) VALUES (?, ?, ?, 'EMAIL', ?, ?, ?, ?)
    `,
    )
    .run(
      id,
      reservation.id,
      purpose,
      failed ? "FAILED" : "SENT",
      now,
      failed ? null : now,
      failed ? "Notification delivery unavailable" : null,
    );
  appendAudit(database, {
    actorId: "system",
    actorType: "SYSTEM",
    eventType: failed
      ? "SIMULATED_NOTIFICATION_FAILED"
      : "SIMULATED_NOTIFICATION_SENT",
    entityType: "ACTION_NOTIFICATION",
    entityId: id,
    locationId: reservation.location_id,
    previousValue: null,
    newValue: {
      status: failed ? "FAILED" : "SENT",
      purpose,
      simulated: true,
    },
    policyVersion: reservation.policy_version,
    result: failed ? "FAILED" : "SUCCESS",
    metadata: { reservationId: reservation.id },
  });
}

export function confirmReservation(
  reservationId: string,
  session: VisitorSession,
) {
  const initial = getReservation(reservationId);
  if (!initial) throw new Error("Reservation not found.");
  requireVisitorOwnership(initial, session);
  if (initial.status === "CONFIRMED") return initial;
  if (initial.status !== "UNCONFIRMED") {
    throw new Error("This reservation can no longer be confirmed.");
  }
  if (new Date(initial.scheduled_start) <= new Date()) {
    throw new Error("Past reservations cannot be confirmed.");
  }

  const transaction = database.transaction(() => {
    const current = getReservation(reservationId);
    if (!current) throw new Error("Reservation not found.");
    const now = new Date().toISOString();
    const update = database
      .prepare(
        `
        UPDATE reservations
        SET status = 'CONFIRMED', confirmed_at = ?,
          confirmation_channel = 'WEB', modified_at = ?, version = version + 1
        WHERE id = ? AND status = 'UNCONFIRMED' AND version = ?
      `,
      )
      .run(now, now, current.id, current.version);
    if (update.changes !== 1) {
      throw new Error("The reservation changed. Refresh and try again.");
    }
    appendAudit(database, {
      actorId: session.visitorId,
      actorType: "VISITOR",
      eventType: "RESERVATION_CONFIRMED",
      entityType: "RESERVATION",
      entityId: current.id,
      locationId: current.location_id,
      previousValue: { status: current.status },
      newValue: {
        status: "CONFIRMED",
        confirmedAt: now,
        channel: "WEB",
      },
      policyVersion: current.policy_version,
      result: "SUCCESS",
    });
  });
  transaction.immediate();
  const confirmed = getReservation(reservationId)!;
  createActionNotification(confirmed, "CONFIRMATION");
  return confirmed;
}

function executeCancellation(
  connection: Database.Database,
  reservation: ReservationDetail,
  session: DemoSession,
) {
  const existing = connection
    .prepare(
      `
      SELECT confirmation_number FROM cancellation_transactions
      WHERE reservation_id = ?
    `,
    )
    .get(reservation.id) as { confirmation_number: string } | undefined;
  if (existing) return existing.confirmation_number;

  if (
    !["UNCONFIRMED", "CONFIRMED", "EXCEPTION_REVIEW"].includes(
      reservation.status,
    )
  ) {
    throw new Error("This reservation is not eligible for cancellation.");
  }

  const now = new Date().toISOString();
  const requestUpdate = connection
    .prepare(
      `
      UPDATE reservations
      SET status = 'CANCELLATION_REQUESTED', modified_at = ?,
        version = version + 1
      WHERE id = ? AND version = ?
    `,
    )
    .run(now, reservation.id, reservation.version);
  if (requestUpdate.changes !== 1) {
    throw new Error("The reservation changed. Refresh and try again.");
  }

  appendAudit(connection, {
    actorId: actor(session).id,
    actorType: actor(session).type,
    eventType: "CANCELLATION_REQUESTED",
    entityType: "RESERVATION",
    entityId: reservation.id,
    locationId: reservation.location_id,
    previousValue: { status: reservation.status },
    newValue: { status: "CANCELLATION_REQUESTED" },
    policyVersion: reservation.policy_version,
    result: "SUCCESS",
  });

  if (getDemoState("release_failure") === "true") {
    throw new Error(
      "Inventory could not be released. No cancellation changes were saved.",
    );
  }

  const release = connection
    .prepare(
      `
      UPDATE inventory_slots
      SET status = 'AVAILABLE', reservation_id = NULL,
        released_from_reservation_id = ?, updated_at = ?
      WHERE id = ? AND reservation_id = ?
        AND status IN ('RESERVED', 'REBOOKED')
    `,
    )
    .run(reservation.id, now, reservation.slot_id, reservation.id);
  if (release.changes !== 1) {
    throw new Error(
      "Inventory could not be released. No cancellation changes were saved.",
    );
  }

  const completed = connection
    .prepare(
      `
      UPDATE reservations
      SET status = 'CANCELLED', cancelled_at = ?, modified_at = ?,
        version = version + 1
      WHERE id = ? AND status = 'CANCELLATION_REQUESTED'
    `,
    )
    .run(now, now, reservation.id);
  if (completed.changes !== 1) {
    throw new Error("Cancellation could not be completed.");
  }

  const confirmationNumber = newCancellationNumber();
  connection
    .prepare(
      `
      INSERT INTO cancellation_transactions (
        id, reservation_id, confirmation_number, policy_id,
        inventory_slot_id, inventory_released, actor_id, completed_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `,
    )
    .run(
      randomId("cancellation"),
      reservation.id,
      confirmationNumber,
      reservation.policy_id,
      reservation.slot_id,
      actor(session).id,
      now,
    );

  appendAudit(connection, {
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "INVENTORY_RELEASED",
    entityType: "INVENTORY_SLOT",
    entityId: reservation.slot_id,
    locationId: reservation.location_id,
    previousValue: {
      status: reservation.inventory_status,
      reservationId: reservation.id,
    },
    newValue: { status: "AVAILABLE", sourceReservationId: reservation.id },
    policyVersion: reservation.policy_version,
    result: "SUCCESS",
  });
  appendAudit(connection, {
    actorId: actor(session).id,
    actorType: actor(session).type,
    eventType: "RESERVATION_CANCELLED",
    entityType: "RESERVATION",
    entityId: reservation.id,
    locationId: reservation.location_id,
    previousValue: { status: "CANCELLATION_REQUESTED" },
    newValue: { status: "CANCELLED" },
    policyVersion: reservation.policy_version,
    result: "SUCCESS",
    metadata: {
      confirmationNumber,
      inventorySlotId: reservation.slot_id,
    },
  });
  return confirmationNumber;
}

export function cancelReservation(
  reservationId: string,
  acknowledged: boolean,
  session: VisitorSession,
) {
  if (!acknowledged) {
    throw new Error("Confirm that you want to cancel this reservation.");
  }
  const initial = getReservation(reservationId);
  if (!initial) throw new Error("Reservation not found.");
  requireVisitorOwnership(initial, session);
  if (initial.status === "CANCELLED" && initial.cancellation_confirmation) {
    return {
      reservation: initial,
      confirmationNumber: initial.cancellation_confirmation,
    };
  }
  if (new Date() > new Date(initial.cancellation_deadline)) {
    throw new Error(
      "The cancellation deadline has passed. Request an exception review.",
    );
  }

  const transaction = database.transaction(() => {
    const current = getReservation(reservationId);
    if (!current) throw new Error("Reservation not found.");
    return executeCancellation(database, current, session);
  });
  const confirmationNumber = transaction.immediate();
  const cancelled = getReservation(reservationId)!;
  createActionNotification(cancelled, "CANCELLATION");
  return { reservation: cancelled, confirmationNumber };
}

export function submitExceptionRequest(
  reservationId: string,
  visitorNote: string,
  session: VisitorSession,
) {
  const reservation = getReservation(reservationId);
  if (!reservation) throw new Error("Reservation not found.");
  requireVisitorOwnership(reservation, session);
  if (new Date() <= new Date(reservation.cancellation_deadline)) {
    throw new Error(
      "This reservation is still eligible for normal cancellation.",
    );
  }
  if (!["UNCONFIRMED", "CONFIRMED"].includes(reservation.status)) {
    if (reservation.status === "EXCEPTION_REVIEW") {
      return database
        .prepare(
          `
          SELECT id FROM exception_requests
          WHERE reservation_id = ? AND status = 'PENDING'
          ORDER BY submitted_at DESC LIMIT 1
        `,
        )
        .get(reservation.id) as { id: string };
    }
    throw new Error("This reservation cannot be submitted for review.");
  }

  const transaction = database.transaction(() => {
    const now = new Date().toISOString();
    const id = randomId("exception");
    const update = database
      .prepare(
        `
        UPDATE reservations
        SET status = 'EXCEPTION_REVIEW', modified_at = ?, version = version + 1
        WHERE id = ? AND status IN ('UNCONFIRMED', 'CONFIRMED') AND version = ?
      `,
      )
      .run(now, reservation.id, reservation.version);
    if (update.changes !== 1) {
      throw new Error("The reservation changed. Refresh and try again.");
    }
    database
      .prepare(
        `
        INSERT INTO exception_requests (
          id, reservation_id, status, prior_reservation_status,
          eligibility_reason, visitor_note, submitted_at
        ) VALUES (?, ?, 'PENDING', ?, 'Cancellation deadline has passed.', ?, ?)
      `,
      )
      .run(id, reservation.id, reservation.status, visitorNote || null, now);
    appendAudit(database, {
      actorId: session.visitorId,
      actorType: "VISITOR",
      eventType: "EXCEPTION_SUBMITTED",
      entityType: "EXCEPTION_REQUEST",
      entityId: id,
      locationId: reservation.location_id,
      previousValue: { reservationStatus: reservation.status },
      newValue: {
        status: "PENDING",
        reservationStatus: "EXCEPTION_REVIEW",
      },
      policyVersion: reservation.policy_version,
      result: "SUCCESS",
      metadata: { reservationId: reservation.id },
    });
    return { id };
  });
  return transaction.immediate();
}

export function decideException(
  exceptionId: string,
  decision: "APPROVED" | "DENIED",
  reason: string,
  session: OperationalSession,
) {
  if (session.role !== "authorized_manager") {
    throw new Error("Only an authorized manager can decide exceptions.");
  }
  if (!reason.trim()) throw new Error("A decision reason is required.");

  const transaction = database.transaction(() => {
    const exception = database
      .prepare(
        `
        SELECT ex.*, r.location_id
        FROM exception_requests ex
        JOIN reservations r ON r.id = ex.reservation_id
        WHERE ex.id = ?
      `,
      )
      .get(exceptionId) as
      | {
          id: string;
          reservation_id: string;
          status: string;
          prior_reservation_status: string;
          location_id: string;
        }
      | undefined;
    if (!exception) throw new Error("Exception request not found.");
    if (!session.locationIds.includes(exception.location_id)) {
      throw new Error("You are not authorized for this location.");
    }
    if (exception.status !== "PENDING") {
      throw new Error("This exception has already been decided.");
    }
    const reservation = getReservation(exception.reservation_id);
    if (!reservation) throw new Error("Reservation not found.");
    const now = new Date().toISOString();

    database
      .prepare(
        `
        UPDATE exception_requests
        SET status = ?, decided_at = ?, decided_by = ?, decision_reason = ?
        WHERE id = ? AND status = 'PENDING'
      `,
      )
      .run(decision, now, session.displayName, reason.trim(), exception.id);

    let confirmationNumber: string | null = null;
    if (decision === "APPROVED") {
      confirmationNumber = executeCancellation(database, reservation, session);
    } else {
      const restore = database
        .prepare(
          `
          UPDATE reservations
          SET status = ?, modified_at = ?, version = version + 1
          WHERE id = ? AND status = 'EXCEPTION_REVIEW'
        `,
        )
        .run(exception.prior_reservation_status, now, exception.reservation_id);
      if (restore.changes !== 1) {
        throw new Error("Reservation state could not be restored.");
      }
    }

    appendAudit(database, {
      actorId: session.accountId,
      actorType: "AUTHORIZED_MANAGER",
      eventType:
        decision === "APPROVED" ? "EXCEPTION_APPROVED" : "EXCEPTION_DENIED",
      entityType: "EXCEPTION_REQUEST",
      entityId: exception.id,
      locationId: reservation.location_id,
      previousValue: { status: "PENDING" },
      newValue: { status: decision, reason: reason.trim() },
      policyVersion: reservation.policy_version,
      result: "SUCCESS",
      metadata: {
        reservationId: reservation.id,
        confirmationNumber,
      },
    });
    return { reservationId: reservation.id, decision };
  });

  const result = transaction.immediate();
  const reservation = getReservation(result.reservationId)!;
  createActionNotification(
    reservation,
    result.decision === "APPROVED" ? "CANCELLATION" : "EXCEPTION_DECISION",
  );
  return result;
}

export function rebookAvailableSlot(slotId: string) {
  let conflict = false;
  const transaction = database.transaction(() => {
    const slot = database
      .prepare(
        `
        SELECT s.*, source.policy_id, source.id AS source_reservation_id,
          source.policy_id, p.version AS policy_version, l.name AS location_name,
          i.name AS item_name
        FROM inventory_slots s
        JOIN reservations source ON source.id = s.released_from_reservation_id
        JOIN policies p ON p.id = source.policy_id
        JOIN locations l ON l.id = s.location_id
        JOIN inventory_items i ON i.id = s.item_id
        WHERE s.id = ?
      `,
      )
      .get(slotId) as
      | {
          id: string;
          location_id: string;
          item_id: string;
          scheduled_start: string;
          scheduled_end: string;
          status: string;
          source_reservation_id: string;
          policy_id: string;
          policy_version: string;
          location_name: string;
          item_name: string;
        }
      | undefined;
    if (!slot) throw new Error("Available inventory was not found.");
    if (slot.status !== "AVAILABLE") {
      conflict = true;
      throw new Error(
        "This inventory was just reserved by another visitor. No reservation was created.",
      );
    }
    const now = new Date().toISOString();
    const visitorId = randomId("visitor");
    const reservationId = randomId("reservation");
    const reservationNumber = newReservationNumber();
    const accessToken = randomId("secure");
    database
      .prepare(
        `
        INSERT INTO visitors (id, first_name, last_name, email, phone)
        VALUES (?, 'Second', 'Visitor', 'second.visitor@example.test', NULL)
      `,
      )
      .run(visitorId);

    const deadline = new Date(
      new Date(slot.scheduled_start).getTime() - 86_400_000,
    ).toISOString();
    database
      .prepare(
        `
        INSERT INTO reservations (
          id, reservation_number, visitor_id, location_id, item_id, slot_id,
          scenario_bucket, scheduled_start, scheduled_end, status, party_size,
          policy_id, cancellation_deadline, verification_hash,
          access_token_hash, created_at, modified_at, confirmed_at,
          confirmation_channel, source_reservation_id
        ) VALUES (
          ?, ?, ?, ?, ?, ?, 'CONFIRMED_UPCOMING', ?, ?, 'CONFIRMED', 1,
          ?, ?, ?, ?, ?, ?, ?, 'WEB', ?
        )
      `,
      )
      .run(
        reservationId,
        reservationNumber,
        visitorId,
        slot.location_id,
        slot.item_id,
        slot.id,
        slot.scheduled_start,
        slot.scheduled_end,
        slot.policy_id,
        deadline,
        hashLookupValue("Visitor"),
        hashLookupValue(accessToken),
        now,
        now,
        now,
        slot.source_reservation_id,
      );

    const claim = database
      .prepare(
        `
        UPDATE inventory_slots
        SET status = 'REBOOKED', reservation_id = ?, updated_at = ?
        WHERE id = ? AND status = 'AVAILABLE'
      `,
      )
      .run(reservationId, now, slot.id);
    if (claim.changes !== 1) {
      conflict = true;
      throw new Error(
        "This inventory was just reserved by another visitor. No reservation was created.",
      );
    }

    database
      .prepare(
        `
        INSERT INTO rebooking_transactions (
          id, source_reservation_id, replacement_reservation_id,
          inventory_slot_id, completed_at
        ) VALUES (?, ?, ?, ?, ?)
      `,
      )
      .run(
        randomId("rebooking"),
        slot.source_reservation_id,
        reservationId,
        slot.id,
        now,
      );

    appendAudit(database, {
      actorId: visitorId,
      actorType: "VISITOR",
      eventType: "RESERVATION_CREATED",
      entityType: "RESERVATION",
      entityId: reservationId,
      locationId: slot.location_id,
      previousValue: null,
      newValue: { reservationNumber, status: "CONFIRMED" },
      policyVersion: slot.policy_version,
      result: "SUCCESS",
      metadata: { sourceReservationId: slot.source_reservation_id },
    });
    appendAudit(database, {
      actorId: visitorId,
      actorType: "VISITOR",
      eventType: "INVENTORY_REBOOKED",
      entityType: "INVENTORY_SLOT",
      entityId: slot.id,
      locationId: slot.location_id,
      previousValue: {
        status: "AVAILABLE",
        sourceReservationId: slot.source_reservation_id,
      },
      newValue: { status: "REBOOKED", reservationId },
      policyVersion: slot.policy_version,
      result: "SUCCESS",
    });
    return {
      reservationId,
      reservationNumber,
      visitorId,
      displayName: "Second Visitor",
    };
  });

  try {
    return transaction.immediate();
  } catch (error) {
    if (conflict) {
      appendAudit(database, {
        actorId: "second-visitor",
        actorType: "VISITOR",
        eventType: "REBOOKING_CONFLICT",
        entityType: "INVENTORY_SLOT",
        entityId: slotId,
        previousValue: { status: "AVAILABLE" },
        newValue: { status: "CLAIMED_BY_ANOTHER_VISITOR" },
        policyVersion: null,
        result: "FAILED",
      });
    }
    throw error;
  }
}

export function runReminderJob(session: OperationalSession) {
  if (session.role !== "demo_presenter") {
    throw new Error("Only an administrator can run the reminder job.");
  }
  const scheduled = database
    .prepare(
      `
      SELECT rem.id, rem.reservation_id, r.location_id, p.version AS policy_version
      FROM reminders rem
      JOIN reservations r ON r.id = rem.reservation_id
      JOIN policies p ON p.id = r.policy_id
      WHERE rem.status = 'SCHEDULED' AND rem.scheduled_at <= ?
    `,
    )
    .all(new Date().toISOString()) as Array<{
    id: string;
    reservation_id: string;
    location_id: string;
    policy_version: string;
  }>;
  const failed = getDemoState("notification_failure") === "true";
  const now = new Date().toISOString();
  const transaction = database.transaction(() => {
    for (const reminder of scheduled) {
      database
        .prepare(
          `
          UPDATE reminders
          SET status = ?, sent_at = ?, delivered_at = ?, failed_at = ?,
            failure_reason = ?
          WHERE id = ? AND status = 'SCHEDULED'
        `,
        )
        .run(
          failed ? "FAILED" : "DELIVERED",
          failed ? null : now,
          failed ? null : now,
          failed ? now : null,
          failed ? "Notification delivery unavailable" : null,
          reminder.id,
        );
      if (!failed) {
        appendAudit(database, {
          actorId: "system",
          actorType: "SYSTEM",
          eventType: "REMINDER_SENT",
          entityType: "REMINDER",
          entityId: reminder.id,
          locationId: reminder.location_id,
          previousValue: { status: "SCHEDULED" },
          newValue: { status: "SENT", simulated: true },
          policyVersion: reminder.policy_version,
          result: "SUCCESS",
          metadata: { reservationId: reminder.reservation_id },
        });
      }
      appendAudit(database, {
        actorId: "system",
        actorType: "SYSTEM",
        eventType: failed ? "REMINDER_FAILED" : "REMINDER_DELIVERED",
        entityType: "REMINDER",
        entityId: reminder.id,
        locationId: reminder.location_id,
        previousValue: { status: failed ? "SCHEDULED" : "SENT" },
        newValue: {
          status: failed ? "FAILED" : "DELIVERED",
          simulated: true,
        },
        policyVersion: reminder.policy_version,
        result: failed ? "FAILED" : "SUCCESS",
        metadata: { reservationId: reminder.reservation_id },
      });
    }
  });
  transaction.immediate();
  return scheduled.length;
}

export function retryReminder(reminderId: string, session: OperationalSession) {
  if (!["site_staff", "authorized_manager"].includes(session.role)) {
    throw new Error("This role cannot retry reminders.");
  }
  const reminder = database
    .prepare(
      `
      SELECT rem.*, r.location_id, p.version AS policy_version
      FROM reminders rem
      JOIN reservations r ON r.id = rem.reservation_id
      JOIN policies p ON p.id = r.policy_id
      WHERE rem.id = ?
    `,
    )
    .get(reminderId) as
    | {
        id: string;
        reservation_id: string;
        status: string;
        location_id: string;
        policy_version: string;
      }
    | undefined;
  if (!reminder) throw new Error("Reminder not found.");
  if (!session.locationIds.includes(reminder.location_id)) {
    throw new Error("You are not authorized for this location.");
  }
  if (reminder.status !== "FAILED") return;
  const now = new Date().toISOString();
  database
    .prepare(
      `
      UPDATE reminders SET status = 'DELIVERED', sent_at = ?,
        delivered_at = ?, failed_at = NULL, failure_reason = NULL
      WHERE id = ? AND status = 'FAILED'
    `,
    )
    .run(now, now, reminder.id);
  appendAudit(database, {
    actorId: session.accountId,
    actorType: session.role.toUpperCase(),
    eventType: "REMINDER_RETRIED",
    entityType: "REMINDER",
    entityId: reminder.id,
    locationId: reminder.location_id,
    previousValue: { status: "FAILED" },
    newValue: { status: "DELIVERED", simulated: true },
    policyVersion: reminder.policy_version,
    result: "SUCCESS",
    metadata: { reservationId: reminder.reservation_id },
  });
}

export function setNotificationFailureMode(
  enabled: boolean,
  session: OperationalSession,
) {
  if (session.role !== "demo_presenter") {
    throw new Error("Only an administrator can change delivery controls.");
  }
  const previous = getDemoState("notification_failure") === "true";
  setDemoState("notification_failure", String(enabled));
  appendAudit(database, {
    actorId: session.accountId,
    actorType: "DEMO_PRESENTER",
    eventType: "SIMULATION_MODE_CHANGED",
    entityType: "DEMO",
    entityId: "notification_failure",
    previousValue: { enabled: previous },
    newValue: { enabled },
    policyVersion: null,
    result: "SUCCESS",
  });
}
