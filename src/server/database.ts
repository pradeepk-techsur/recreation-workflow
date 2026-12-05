import "server-only";

import Database from "better-sqlite3";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type {
  OperationalRole,
  OperationalSession,
  ScenarioBucket,
} from "@/lib/domain";

const databasePath =
  process.env.DATABASE_PATH === ":memory:"
    ? ":memory:"
    : resolve(
        /* turbopackIgnore: true */ process.cwd(),
        process.env.DATABASE_PATH ?? "data/vrm.db",
      );

if (databasePath !== ":memory:") {
  mkdirSync(dirname(databasePath), { recursive: true });
}

const CREATE_SCHEMA = `
  CREATE TABLE locations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    region TEXT NOT NULL,
    time_zone TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('OPEN', 'CLOSED'))
  );

  CREATE TABLE visitors (
    id TEXT PRIMARY KEY,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    synthetic INTEGER NOT NULL DEFAULT 1 CHECK(synthetic = 1)
  );

  CREATE TABLE demo_accounts (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK(role IN ('site_staff', 'authorized_manager', 'demo_presenter')),
    display_name TEXT NOT NULL
  );

  CREATE TABLE account_locations (
    account_id TEXT NOT NULL REFERENCES demo_accounts(id),
    location_id TEXT NOT NULL REFERENCES locations(id),
    PRIMARY KEY(account_id, location_id)
  );

  CREATE TABLE inventory_items (
    id TEXT PRIMARY KEY,
    location_id TEXT NOT NULL REFERENCES locations(id),
    name TEXT NOT NULL,
    item_type TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('ACTIVE', 'INACTIVE'))
  );

  CREATE TABLE policies (
    id TEXT PRIMARY KEY,
    version TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    full_text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE reservations (
    id TEXT PRIMARY KEY,
    reservation_number TEXT NOT NULL UNIQUE,
    visitor_id TEXT NOT NULL REFERENCES visitors(id),
    location_id TEXT NOT NULL REFERENCES locations(id),
    item_id TEXT NOT NULL REFERENCES inventory_items(id),
    slot_id TEXT NOT NULL,
    scenario_bucket TEXT NOT NULL CHECK(scenario_bucket IN (
      'CONFIRMED_UPCOMING', 'UNCONFIRMED_UPCOMING', 'ELIGIBLE_CANCELLATION',
      'LATE_CANCELLATION_EXCEPTION', 'CANCELLED_AVAILABLE',
      'CANCELLED_REBOOKED', 'COMPLETED', 'NO_SHOW'
    )),
    scheduled_start TEXT NOT NULL,
    scheduled_end TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN (
      'UNCONFIRMED', 'CONFIRMED', 'CANCELLATION_REQUESTED',
      'EXCEPTION_REVIEW', 'CANCELLED', 'COMPLETED', 'NO_SHOW'
    )),
    party_size INTEGER NOT NULL,
    policy_id TEXT NOT NULL REFERENCES policies(id),
    cancellation_deadline TEXT NOT NULL,
    verification_hash TEXT NOT NULL,
    access_token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    modified_at TEXT NOT NULL,
    confirmed_at TEXT,
    confirmation_channel TEXT,
    cancelled_at TEXT,
    source_reservation_id TEXT REFERENCES reservations(id),
    version INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE inventory_slots (
    id TEXT PRIMARY KEY,
    location_id TEXT NOT NULL REFERENCES locations(id),
    item_id TEXT NOT NULL REFERENCES inventory_items(id),
    scheduled_start TEXT NOT NULL,
    scheduled_end TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('RESERVED', 'AVAILABLE', 'REBOOKED', 'UNAVAILABLE')),
    reservation_id TEXT REFERENCES reservations(id),
    released_from_reservation_id TEXT REFERENCES reservations(id),
    updated_at TEXT NOT NULL
  );

  CREATE TABLE reminders (
    id TEXT PRIMARY KEY,
    reservation_id TEXT NOT NULL REFERENCES reservations(id),
    channel TEXT NOT NULL CHECK(channel IN ('EMAIL', 'SMS')),
    status TEXT NOT NULL CHECK(status IN ('SCHEDULED', 'SENT', 'DELIVERED', 'FAILED')),
    simulated INTEGER NOT NULL DEFAULT 1 CHECK(simulated = 1),
    scheduled_at TEXT NOT NULL,
    sent_at TEXT,
    delivered_at TEXT,
    failed_at TEXT,
    failure_reason TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE action_notifications (
    id TEXT PRIMARY KEY,
    reservation_id TEXT NOT NULL REFERENCES reservations(id),
    purpose TEXT NOT NULL CHECK(purpose IN ('CONFIRMATION', 'CANCELLATION', 'EXCEPTION_DECISION')),
    channel TEXT NOT NULL CHECK(channel IN ('EMAIL', 'SMS')),
    status TEXT NOT NULL CHECK(status IN ('SENT', 'FAILED')),
    simulated INTEGER NOT NULL DEFAULT 1 CHECK(simulated = 1),
    created_at TEXT NOT NULL,
    sent_at TEXT,
    failure_reason TEXT
  );

  CREATE TABLE cancellation_transactions (
    id TEXT PRIMARY KEY,
    reservation_id TEXT NOT NULL UNIQUE REFERENCES reservations(id),
    confirmation_number TEXT NOT NULL UNIQUE,
    policy_id TEXT NOT NULL REFERENCES policies(id),
    inventory_slot_id TEXT NOT NULL REFERENCES inventory_slots(id),
    inventory_released INTEGER NOT NULL CHECK(inventory_released = 1),
    actor_id TEXT NOT NULL,
    completed_at TEXT NOT NULL
  );

  CREATE TABLE exception_requests (
    id TEXT PRIMARY KEY,
    reservation_id TEXT NOT NULL REFERENCES reservations(id),
    status TEXT NOT NULL CHECK(status IN ('PENDING', 'APPROVED', 'DENIED')),
    prior_reservation_status TEXT NOT NULL,
    eligibility_reason TEXT NOT NULL,
    visitor_note TEXT,
    submitted_at TEXT NOT NULL,
    decided_at TEXT,
    decided_by TEXT,
    decision_reason TEXT
  );

  CREATE TABLE rebooking_transactions (
    id TEXT PRIMARY KEY,
    source_reservation_id TEXT NOT NULL REFERENCES reservations(id),
    replacement_reservation_id TEXT NOT NULL UNIQUE REFERENCES reservations(id),
    inventory_slot_id TEXT NOT NULL REFERENCES inventory_slots(id),
    completed_at TEXT NOT NULL
  );

  CREATE TABLE audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    occurred_at TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_type TEXT NOT NULL,
    event_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    location_id TEXT REFERENCES locations(id),
    previous_value TEXT,
    new_value TEXT,
    policy_version TEXT,
    result TEXT NOT NULL,
    metadata TEXT NOT NULL,
    previous_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL UNIQUE
  );

  CREATE TABLE demo_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE INDEX idx_reservation_lookup ON reservations(reservation_number);
  CREATE INDEX idx_reservation_location_status ON reservations(location_id, status);
  CREATE INDEX idx_inventory_availability ON inventory_slots(location_id, status, scheduled_start);
  CREATE INDEX idx_reminder_reservation ON reminders(reservation_id, status);
  CREATE INDEX idx_exception_status ON exception_requests(status, submitted_at);
  CREATE INDEX idx_audit_entity ON audit_events(entity_type, entity_id);
  CREATE INDEX idx_audit_location ON audit_events(location_id, occurred_at);

  CREATE TRIGGER audit_events_no_update
  BEFORE UPDATE ON audit_events
  BEGIN
    SELECT RAISE(ABORT, 'Audit events are append-only');
  END;

  CREATE TRIGGER audit_events_no_delete
  BEFORE DELETE ON audit_events
  BEGIN
    SELECT RAISE(ABORT, 'Audit events are append-only');
  END;
`;

export function hashLookupValue(value: string) {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

function dropAllUserTables(connection: Database.Database) {
  const tables = connection
    .prepare(
      `
      SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    `,
    )
    .all() as Array<{ name: string }>;
  for (const { name } of tables) {
    connection.exec(`DROP TABLE "${name.replaceAll('"', '""')}"`);
  }
}

function migrate(connection: Database.Database) {
  let version: string | undefined;
  try {
    version = (
      connection
        .prepare("SELECT value FROM demo_state WHERE key = 'schema_version'")
        .get() as { value?: string } | undefined
    )?.value;
  } catch {
    version = undefined;
  }

  if (version !== "4") {
    dropAllUserTables(connection);
    connection.exec(CREATE_SCHEMA);
    connection
      .prepare(
        "INSERT INTO demo_state (key, value) VALUES ('schema_version', '4')",
      )
      .run();
  }
}

function addDays(value: Date, days: number) {
  return new Date(value.getTime() + days * 86_400_000);
}

function zonedDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  timeZone: string,
) {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour);
  const guess = new Date(targetAsUtc);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(guess)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  const offset =
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour) - targetAsUtc;
  return new Date(targetAsUtc - offset);
}

function nextSaturdayAtTenEastern(now: Date) {
  const timeZone = "America/New_York";
  const localParts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    })
      .formatToParts(now)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  const localDate = new Date(
    Date.UTC(localParts.year, localParts.month - 1, localParts.day),
  );
  const daysUntilSaturday = (6 - localDate.getUTCDay() + 7) % 7 || 7;
  localDate.setUTCDate(localDate.getUTCDate() + daysUntilSaturday);
  return zonedDate(
    localDate.getUTCFullYear(),
    localDate.getUTCMonth() + 1,
    localDate.getUTCDate(),
    10,
    timeZone,
  );
}

type SeedReservation = {
  id: string;
  number: string;
  visitorId: string;
  itemId: string;
  locationId: string;
  slotId: string;
  bucket: ScenarioBucket;
  start: Date;
  status: string;
  deadline: Date;
  sourceReservationId?: string;
};

function seed(connection: Database.Database) {
  const existing = connection
    .prepare("SELECT value FROM demo_state WHERE key = 'seeded_at'")
    .get() as { value: string } | undefined;
  if (existing) return;

  const now = new Date();
  const nowIso = now.toISOString();
  const primaryStart = nextSaturdayAtTenEastern(now);
  const primaryDeadline = addDays(primaryStart, -1);
  const policyId = "policy-standard-v1";

  const insertLocation = connection.prepare(`
      INSERT INTO locations (id, name, region, time_zone, status)
      VALUES (?, ?, ?, ?, 'OPEN')
    `);
  insertLocation.run(
    "location-lakeview",
    "Lakeview Recreation Center",
    "North District",
    "America/New_York",
  );
  insertLocation.run(
    "location-riverbend",
    "Riverbend Activity Center",
    "South District",
    "America/Chicago",
  );

  const insertVisitor = connection.prepare(`
      INSERT INTO visitors (id, first_name, last_name, email, phone)
      VALUES (?, ?, ?, ?, ?)
    `);
  const visitorNames = [
    ["visitor-jamie", "Jamie", "Carter"],
    ["visitor-avery", "Avery", "Nguyen"],
    ["visitor-morgan", "Morgan", "Reyes"],
    ["visitor-riley", "Riley", "Chen"],
    ["visitor-sam", "Sam", "Patel"],
    ["visitor-drew", "Drew", "Williams"],
    ["visitor-quinn", "Quinn", "Davis"],
    ["visitor-skyler", "Skyler", "Brown"],
    ["visitor-cameron", "Cameron", "Miller"],
    ["visitor-dakota", "Dakota", "Wilson"],
  ] as const;
  visitorNames.forEach(([id, first, last], index) => {
    insertVisitor.run(
      id,
      first,
      last,
      `${first.toLowerCase()}.${last.toLowerCase()}@example.test`,
      `202-555-${String(1000 + index).padStart(4, "0")}`,
    );
  });

  const insertAccount = connection.prepare(`
      INSERT INTO demo_accounts (id, role, display_name) VALUES (?, ?, ?)
    `);
  insertAccount.run("account-staff", "site_staff", "Taylor Brooks");
  insertAccount.run("account-manager", "authorized_manager", "Alex Parker");
  insertAccount.run(
    "account-presenter",
    "demo_presenter",
    "System Administrator",
  );

  const insertPermission = connection.prepare(`
      INSERT INTO account_locations (account_id, location_id) VALUES (?, ?)
    `);
  insertPermission.run("account-staff", "location-lakeview");
  insertPermission.run("account-manager", "location-lakeview");
  insertPermission.run("account-manager", "location-riverbend");
  insertPermission.run("account-presenter", "location-lakeview");
  insertPermission.run("account-presenter", "location-riverbend");

  const insertItem = connection.prepare(`
      INSERT INTO inventory_items
        (id, location_id, name, item_type, capacity, status)
      VALUES (?, ?, ?, ?, ?, 'ACTIVE')
    `);
  insertItem.run(
    "item-single-kayak",
    "location-lakeview",
    "Single kayak",
    "EQUIPMENT",
    1,
  );
  insertItem.run(
    "item-double-kayak",
    "location-lakeview",
    "Double kayak",
    "EQUIPMENT",
    2,
  );
  insertItem.run(
    "item-paddleboard",
    "location-lakeview",
    "Paddleboard",
    "EQUIPMENT",
    1,
  );
  insertItem.run(
    "item-picnic-shelter",
    "location-riverbend",
    "Picnic shelter",
    "FACILITY",
    20,
  );

  connection
    .prepare(
      `
        INSERT INTO policies (id, version, name, full_text, created_at)
        VALUES (?, '1.0', 'Standard visitor cancellation',
          'Cancel by the displayed deadline to release the reserved item immediately. After the deadline, a manager must review and approve an exception. Payments, refunds, and fees are outside this workflow.',
          ?)
      `,
    )
    .run(policyId, nowIso);

  const visitors = visitorNames.map(([id]) => id);
  const items = [
    ["item-single-kayak", "location-lakeview"],
    ["item-double-kayak", "location-lakeview"],
    ["item-paddleboard", "location-lakeview"],
    ["item-picnic-shelter", "location-riverbend"],
  ] as const;
  const records: SeedReservation[] = [];
  const addRecord = (
    number: string,
    bucket: ScenarioBucket,
    status: string,
    dayOffset: number,
    overrides: Partial<SeedReservation> = {},
  ) => {
    const index = records.length;
    const [itemId, locationId] = items[index % items.length];
    const start = addDays(primaryStart, dayOffset);
    records.push({
      id: `res-${String(index + 1).padStart(2, "0")}`,
      number,
      visitorId: visitors[index % visitors.length],
      itemId,
      locationId,
      slotId: `slot-${String(index + 1).padStart(2, "0")}`,
      bucket,
      start,
      status,
      deadline: addDays(start, -1),
      ...overrides,
    });
  };

  addRecord("RES-1001", "CONFIRMED_UPCOMING", "CONFIRMED", 21, {
    slotId: "slot-rebooked-history",
    sourceReservationId: "res-18",
    visitorId: "visitor-morgan",
    itemId: "item-double-kayak",
    locationId: "location-lakeview",
  });
  for (let index = 2; index <= 8; index += 1) {
    addRecord(
      `RES-10${String(index).padStart(2, "0")}`,
      "CONFIRMED_UPCOMING",
      "CONFIRMED",
      7 + index,
    );
  }
  addRecord("RES-1042", "UNCONFIRMED_UPCOMING", "UNCONFIRMED", 0, {
    id: "res-primary",
    visitorId: "visitor-jamie",
    itemId: "item-single-kayak",
    locationId: "location-lakeview",
    slotId: "slot-primary",
    start: primaryStart,
    deadline: primaryDeadline,
  });
  for (let index = 10; index <= 13; index += 1) {
    addRecord(
      `RES-10${index}`,
      "UNCONFIRMED_UPCOMING",
      "UNCONFIRMED",
      14 + index,
    );
  }
  addRecord("RES-1061", "ELIGIBLE_CANCELLATION", "CONFIRMED", 5);
  addRecord("RES-1062", "ELIGIBLE_CANCELLATION", "CONFIRMED", 6);
  addRecord("RES-1070", "LATE_CANCELLATION_EXCEPTION", "EXCEPTION_REVIEW", 2, {
    deadline: new Date(now.getTime() - 3_600_000),
    visitorId: "visitor-avery",
    itemId: "item-paddleboard",
    locationId: "location-lakeview",
  });
  addRecord("RES-1080", "CANCELLED_AVAILABLE", "CANCELLED", 4, {
    visitorId: "visitor-riley",
    itemId: "item-single-kayak",
    locationId: "location-lakeview",
  });
  addRecord("RES-1081", "CANCELLED_REBOOKED", "CANCELLED", 21, {
    slotId: "slot-rebooked-history",
    visitorId: "visitor-sam",
    itemId: "item-double-kayak",
    locationId: "location-lakeview",
  });
  addRecord("RES-1090", "COMPLETED", "COMPLETED", -8);
  addRecord("RES-1091", "NO_SHOW", "NO_SHOW", -6);

  const insertReservation = connection.prepare(`
      INSERT INTO reservations (
        id, reservation_number, visitor_id, location_id, item_id, slot_id,
        scenario_bucket, scheduled_start, scheduled_end, status, party_size,
        policy_id, cancellation_deadline, verification_hash, access_token_hash,
        created_at, modified_at, confirmed_at, confirmation_channel, cancelled_at,
        source_reservation_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  for (const [index, record] of records.entries()) {
    const visitor = visitorNames.find(([id]) => id === record.visitorId);
    const lastName = visitor?.[2] ?? "Visitor";
    const end = new Date(record.start.getTime() + 2 * 3_600_000);
    const confirmed = record.status === "CONFIRMED";
    const cancelled = record.status === "CANCELLED";
    insertReservation.run(
      record.id,
      record.number,
      record.visitorId,
      record.locationId,
      record.itemId,
      record.slotId,
      record.bucket,
      record.start.toISOString(),
      end.toISOString(),
      record.status,
      record.itemId === "item-picnic-shelter" ? 12 : 1,
      policyId,
      record.deadline.toISOString(),
      hashLookupValue(lastName),
      hashLookupValue(
        record.id === "res-primary"
          ? "secure-res-1042-token"
          : `secure-${record.id}-token`,
      ),
      addDays(now, -30 + index).toISOString(),
      nowIso,
      confirmed ? addDays(now, -2).toISOString() : null,
      confirmed ? "WEB" : null,
      cancelled ? addDays(now, -2).toISOString() : null,
      null,
    );
  }
  connection
    .prepare(
      "UPDATE reservations SET source_reservation_id = 'res-18' WHERE id = 'res-01'",
    )
    .run();

  const insertSlot = connection.prepare(`
      INSERT INTO inventory_slots (
        id, location_id, item_id, scheduled_start, scheduled_end, status,
        reservation_id, released_from_reservation_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  for (const record of records) {
    if (
      record.bucket === "CANCELLED_REBOOKED" &&
      record.slotId === "slot-rebooked-history"
    ) {
      continue;
    }
    const end = new Date(record.start.getTime() + 2 * 3_600_000);
    let inventoryStatus = "RESERVED";
    let reservationId: string | null = record.id;
    let releasedFrom: string | null = null;
    if (record.bucket === "CANCELLED_AVAILABLE") {
      inventoryStatus = "AVAILABLE";
      reservationId = null;
      releasedFrom = record.id;
    } else if (record.slotId === "slot-rebooked-history") {
      inventoryStatus = "REBOOKED";
      reservationId = "res-01";
      releasedFrom = "res-18";
    } else if (record.bucket === "COMPLETED" || record.bucket === "NO_SHOW") {
      inventoryStatus = "UNAVAILABLE";
    }
    insertSlot.run(
      record.slotId,
      record.locationId,
      record.itemId,
      record.start.toISOString(),
      end.toISOString(),
      inventoryStatus,
      reservationId,
      releasedFrom,
      nowIso,
    );
  }

  const insertReminder = connection.prepare(`
      INSERT INTO reminders (
        id, reservation_id, channel, status, scheduled_at, sent_at,
        delivered_at, failed_at, failure_reason, created_at
      ) VALUES (?, ?, 'EMAIL', ?, ?, ?, ?, ?, ?, ?)
    `);
  insertReminder.run(
    "reminder-primary",
    "res-primary",
    "SENT",
    addDays(now, -1).toISOString(),
    new Date(now.getTime() - 3_600_000).toISOString(),
    null,
    null,
    null,
    addDays(now, -2).toISOString(),
  );
  insertReminder.run(
    "reminder-delivered",
    "res-02",
    "DELIVERED",
    addDays(now, -2).toISOString(),
    addDays(now, -2).toISOString(),
    addDays(now, -2).toISOString(),
    null,
    null,
    addDays(now, -3).toISOString(),
  );
  insertReminder.run(
    "reminder-failed",
    "res-03",
    "FAILED",
    addDays(now, -1).toISOString(),
    null,
    null,
    addDays(now, -1).toISOString(),
    "Notification delivery unavailable",
    addDays(now, -2).toISOString(),
  );
  insertReminder.run(
    "reminder-scheduled",
    "res-10",
    "SCHEDULED",
    nowIso,
    null,
    null,
    null,
    null,
    nowIso,
  );

  connection
    .prepare(
      `
        INSERT INTO exception_requests (
          id, reservation_id, status, prior_reservation_status,
          eligibility_reason, visitor_note, submitted_at
        ) VALUES (
          'exception-seeded', 'res-16', 'PENDING', 'CONFIRMED',
          'Cancellation deadline has passed.',
          'Unable to use the reservation due to a change in plans.', ?
        )
      `,
    )
    .run(addDays(now, -1).toISOString());

  connection
    .prepare(
      `
        INSERT INTO cancellation_transactions (
          id, reservation_id, confirmation_number, policy_id, inventory_slot_id,
          inventory_released, actor_id, completed_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      `,
    )
    .run(
      "cancellation-available",
      "res-17",
      "CAN-108000",
      policyId,
      "slot-17",
      "visitor-riley",
      addDays(now, -2).toISOString(),
    );
  connection
    .prepare(
      `
        INSERT INTO cancellation_transactions (
          id, reservation_id, confirmation_number, policy_id, inventory_slot_id,
          inventory_released, actor_id, completed_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      `,
    )
    .run(
      "cancellation-rebooked",
      "res-18",
      "CAN-108100",
      policyId,
      "slot-rebooked-history",
      "visitor-sam",
      addDays(now, -3).toISOString(),
    );
  connection
    .prepare(
      `
        INSERT INTO rebooking_transactions (
          id, source_reservation_id, replacement_reservation_id,
          inventory_slot_id, completed_at
        ) VALUES (
          'rebooking-seeded', 'res-18', 'res-01',
          'slot-rebooked-history', ?
        )
      `,
    )
    .run(addDays(now, -2).toISOString());
  connection
    .prepare(
      `
        INSERT INTO action_notifications (
          id, reservation_id, purpose, channel, status, created_at, sent_at
        ) VALUES (
          'notification-seeded', 'res-17', 'CANCELLATION',
          'EMAIL', 'SENT', ?, ?
        )
      `,
    )
    .run(addDays(now, -2).toISOString(), addDays(now, -2).toISOString());

  connection
    .prepare("INSERT INTO demo_state (key, value) VALUES ('seeded_at', ?)")
    .run(nowIso);
  connection
    .prepare(
      "INSERT INTO demo_state (key, value) VALUES ('notification_failure', 'false')",
    )
    .run();
  connection
    .prepare(
      "INSERT INTO demo_state (key, value) VALUES ('release_failure', 'false')",
    )
    .run();

  appendAudit(connection, {
    occurredAt: addDays(now, -4).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "DEMO_INITIALIZED",
    entityType: "DEMO",
    entityId: "canonical-seed",
    previousValue: null,
    newValue: { reservations: 20, synthetic: true },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
  appendAudit(connection, {
    occurredAt: new Date(now.getTime() - 3_600_000).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "REMINDER_SENT",
    entityType: "REMINDER",
    entityId: "reminder-primary",
    locationId: "location-lakeview",
    previousValue: { status: "SCHEDULED" },
    newValue: { status: "SENT", simulated: true },
    policyVersion: null,
    result: "SUCCESS",
    metadata: { reservationId: "res-primary" },
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -3).toISOString(),
    actorId: "visitor-sam",
    actorType: "VISITOR",
    eventType: "RESERVATION_CANCELLED",
    entityType: "RESERVATION",
    entityId: "res-18",
    locationId: "location-lakeview",
    previousValue: { status: "CONFIRMED" },
    newValue: { status: "CANCELLED" },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -2).toISOString(),
    actorId: "visitor-morgan",
    actorType: "VISITOR",
    eventType: "INVENTORY_REBOOKED",
    entityType: "INVENTORY_SLOT",
    entityId: "slot-rebooked-history",
    locationId: "location-lakeview",
    previousValue: { status: "AVAILABLE", sourceReservationId: "res-18" },
    newValue: { status: "REBOOKED", reservationId: "res-01" },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -1).toISOString(),
    actorId: "visitor-avery",
    actorType: "VISITOR",
    eventType: "EXCEPTION_SUBMITTED",
    entityType: "EXCEPTION_REQUEST",
    entityId: "exception-seeded",
    locationId: "location-lakeview",
    previousValue: null,
    newValue: { status: "PENDING", reservationId: "res-16" },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -2).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "REMINDER_DELIVERED",
    entityType: "REMINDER",
    entityId: "reminder-delivered",
    locationId: "location-lakeview",
    previousValue: { status: "SENT" },
    newValue: { status: "DELIVERED", simulated: true },
    policyVersion: "1.0",
    result: "SUCCESS",
    metadata: { reservationId: "res-02" },
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -1).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "REMINDER_FAILED",
    entityType: "REMINDER",
    entityId: "reminder-failed",
    locationId: "location-lakeview",
    previousValue: { status: "SCHEDULED" },
    newValue: {
      status: "FAILED",
      simulated: true,
      reason: "Notification delivery unavailable",
    },
    policyVersion: "1.0",
    result: "FAILED",
    metadata: { reservationId: "res-03" },
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -2).toISOString(),
    actorId: "visitor-riley",
    actorType: "VISITOR",
    eventType: "RESERVATION_CANCELLED",
    entityType: "RESERVATION",
    entityId: "res-17",
    locationId: "location-lakeview",
    previousValue: { status: "CONFIRMED" },
    newValue: { status: "CANCELLED" },
    policyVersion: "1.0",
    result: "SUCCESS",
    metadata: { confirmationNumber: "CAN-108000" },
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -2).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "INVENTORY_RELEASED",
    entityType: "INVENTORY_SLOT",
    entityId: "slot-17",
    locationId: "location-lakeview",
    previousValue: { status: "RESERVED", reservationId: "res-17" },
    newValue: { status: "AVAILABLE", sourceReservationId: "res-17" },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -3).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "INVENTORY_RELEASED",
    entityType: "INVENTORY_SLOT",
    entityId: "slot-rebooked-history",
    locationId: "location-lakeview",
    previousValue: { status: "RESERVED", reservationId: "res-18" },
    newValue: { status: "AVAILABLE", sourceReservationId: "res-18" },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -2).toISOString(),
    actorId: "visitor-morgan",
    actorType: "VISITOR",
    eventType: "RESERVATION_CREATED",
    entityType: "RESERVATION",
    entityId: "res-01",
    locationId: "location-lakeview",
    previousValue: null,
    newValue: { reservationNumber: "RES-1001", status: "CONFIRMED" },
    policyVersion: "1.0",
    result: "SUCCESS",
    metadata: { sourceReservationId: "res-18" },
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -2).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "SIMULATED_NOTIFICATION_SENT",
    entityType: "ACTION_NOTIFICATION",
    entityId: "notification-seeded",
    locationId: "location-lakeview",
    previousValue: null,
    newValue: {
      status: "SENT",
      purpose: "CANCELLATION",
      simulated: true,
    },
    policyVersion: "1.0",
    result: "SUCCESS",
    metadata: { reservationId: "res-17" },
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -8).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "RESERVATION_COMPLETED",
    entityType: "RESERVATION",
    entityId: "res-19",
    locationId: "location-lakeview",
    previousValue: { status: "CONFIRMED" },
    newValue: { status: "COMPLETED" },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
  appendAudit(connection, {
    occurredAt: addDays(now, -6).toISOString(),
    actorId: "system",
    actorType: "SYSTEM",
    eventType: "RESERVATION_NO_SHOW",
    entityType: "RESERVATION",
    entityId: "res-20",
    locationId: "location-riverbend",
    previousValue: { status: "CONFIRMED" },
    newValue: { status: "NO_SHOW" },
    policyVersion: "1.0",
    result: "SUCCESS",
  });
}

const globalStore = globalThis as typeof globalThis & {
  vrmDatabase?: Database.Database;
};

function openDatabase() {
  const connection = new Database(databasePath);
  connection.pragma("busy_timeout = 5000");
  connection.pragma("journal_mode = WAL");
  connection.pragma("foreign_keys = OFF");
  try {
    connection
      .transaction(() => {
        migrate(connection);
        seed(connection);
      })
      .immediate();
  } finally {
    connection.pragma("foreign_keys = ON");
  }
  return connection;
}

export const database = globalStore.vrmDatabase ?? openDatabase();
if (process.env.NODE_ENV !== "production") {
  globalStore.vrmDatabase = database;
}

export type AuditInput = {
  actorId: string;
  actorType: string;
  eventType: string;
  entityType: string;
  entityId: string;
  locationId?: string | null;
  previousValue: unknown;
  newValue: unknown;
  policyVersion: string | null;
  result: string;
  metadata?: Record<string, unknown>;
  occurredAt?: string;
};

function auditHash(
  previousHash: string,
  occurredAt: string,
  event: AuditInput,
  previousValue: string | null,
  newValue: string | null,
  metadata: string,
) {
  return createHash("sha256")
    .update(
      [
        previousHash,
        occurredAt,
        event.actorId,
        event.actorType,
        event.eventType,
        event.entityType,
        event.entityId,
        event.locationId ?? "",
        previousValue ?? "",
        newValue ?? "",
        event.policyVersion ?? "",
        event.result,
        metadata,
      ].join("|"),
    )
    .digest("hex");
}

export function appendAudit(connection: Database.Database, event: AuditInput) {
  const last = connection
    .prepare("SELECT event_hash FROM audit_events ORDER BY id DESC LIMIT 1")
    .get() as { event_hash: string } | undefined;
  const previousHash = last?.event_hash ?? "GENESIS";
  const occurredAt = event.occurredAt ?? new Date().toISOString();
  const previousValue =
    event.previousValue === null ? null : JSON.stringify(event.previousValue);
  const newValue =
    event.newValue === null ? null : JSON.stringify(event.newValue);
  const metadata = JSON.stringify(event.metadata ?? {});
  const eventHash = auditHash(
    previousHash,
    occurredAt,
    event,
    previousValue,
    newValue,
    metadata,
  );

  connection
    .prepare(
      `
      INSERT INTO audit_events (
        occurred_at, actor_id, actor_type, event_type, entity_type, entity_id,
        location_id, previous_value, new_value, policy_version, result,
        metadata, previous_hash, event_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    )
    .run(
      occurredAt,
      event.actorId,
      event.actorType,
      event.eventType,
      event.entityType,
      event.entityId,
      event.locationId ?? null,
      previousValue,
      newValue,
      event.policyVersion,
      event.result,
      metadata,
      previousHash,
      eventHash,
    );
}

export type AccountRow = {
  id: string;
  role: OperationalRole;
  display_name: string;
  location_ids: string[];
};

export function getDemoAccounts() {
  const rows = database
    .prepare(
      `
      SELECT a.id, a.role, a.display_name,
        GROUP_CONCAT(al.location_id) AS location_ids
      FROM demo_accounts a
      LEFT JOIN account_locations al ON al.account_id = a.id
      GROUP BY a.id
      ORDER BY a.rowid
    `,
    )
    .all() as Array<
    Omit<AccountRow, "location_ids"> & { location_ids: string }
  >;
  return rows.map((row) => ({
    ...row,
    location_ids: row.location_ids ? row.location_ids.split(",") : [],
  }));
}

export function getDemoAccount(id: string) {
  return getDemoAccounts().find((account) => account.id === id);
}

export type ReservationDetail = {
  id: string;
  reservation_number: string;
  visitor_id: string;
  location_id: string;
  item_id: string;
  slot_id: string;
  scenario_bucket: ScenarioBucket;
  scheduled_start: string;
  scheduled_end: string;
  status: string;
  party_size: number;
  cancellation_deadline: string;
  created_at: string;
  modified_at: string;
  confirmed_at: string | null;
  confirmation_channel: string | null;
  cancelled_at: string | null;
  source_reservation_id: string | null;
  version: number;
  visitor_name: string;
  visitor_email: string;
  visitor_last_name: string;
  location_name: string;
  location_region: string;
  time_zone: string;
  item_name: string;
  item_type: string;
  item_capacity: number;
  policy_id: string;
  policy_version: string;
  policy_name: string;
  policy_text: string;
  inventory_status: string;
  reminder_id: string | null;
  reminder_status: string | null;
  reminder_channel: string | null;
  reminder_failure_reason: string | null;
  action_notification_status: string | null;
  action_notification_purpose: string | null;
  action_notification_failure_reason: string | null;
  exception_status: string | null;
  cancellation_confirmation: string | null;
  source_reservation_number: string | null;
  replacement_reservation_number: string | null;
};

const RESERVATION_SELECT = `
  SELECT r.*,
    v.first_name || ' ' || v.last_name AS visitor_name,
    v.email AS visitor_email,
    v.last_name AS visitor_last_name,
    l.name AS location_name, l.region AS location_region, l.time_zone,
    i.name AS item_name, i.item_type, i.capacity AS item_capacity,
    p.version AS policy_version, p.name AS policy_name, p.full_text AS policy_text,
    s.status AS inventory_status,
    rem.id AS reminder_id, rem.status AS reminder_status,
    rem.channel AS reminder_channel,
    rem.failure_reason AS reminder_failure_reason,
    action.status AS action_notification_status,
    action.purpose AS action_notification_purpose,
    action.failure_reason AS action_notification_failure_reason,
    ex.status AS exception_status,
    ct.confirmation_number AS cancellation_confirmation,
    source.reservation_number AS source_reservation_number,
    replacement.reservation_number AS replacement_reservation_number
  FROM reservations r
  JOIN visitors v ON v.id = r.visitor_id
  JOIN locations l ON l.id = r.location_id
  JOIN inventory_items i ON i.id = r.item_id
  JOIN policies p ON p.id = r.policy_id
  JOIN inventory_slots s ON s.id = r.slot_id
  LEFT JOIN reminders rem ON rem.id = (
    SELECT id FROM reminders
    WHERE reservation_id = r.id
    ORDER BY created_at DESC LIMIT 1
  )
  LEFT JOIN action_notifications action ON action.id = (
    SELECT id FROM action_notifications
    WHERE reservation_id = r.id
    ORDER BY created_at DESC LIMIT 1
  )
  LEFT JOIN exception_requests ex ON ex.id = (
    SELECT id FROM exception_requests
    WHERE reservation_id = r.id
    ORDER BY submitted_at DESC LIMIT 1
  )
  LEFT JOIN cancellation_transactions ct ON ct.reservation_id = r.id
  LEFT JOIN reservations source ON source.id = r.source_reservation_id
  LEFT JOIN rebooking_transactions rebook ON rebook.id = (
    SELECT id FROM rebooking_transactions
    WHERE source_reservation_id = r.id
    ORDER BY completed_at DESC LIMIT 1
  )
  LEFT JOIN reservations replacement
    ON replacement.id = rebook.replacement_reservation_id
`;

export function getReservation(id: string) {
  return database.prepare(`${RESERVATION_SELECT} WHERE r.id = ?`).get(id) as
    ReservationDetail | undefined;
}

export function getReservationForLookup(
  reservationNumber: string,
  verificationValue: string,
) {
  return database
    .prepare(
      `${RESERVATION_SELECT}
       WHERE UPPER(r.reservation_number) = UPPER(?)
         AND r.verification_hash = ?`,
    )
    .get(reservationNumber.trim(), hashLookupValue(verificationValue)) as
    ReservationDetail | undefined;
}

export function getReservationBySecureToken(token: string) {
  return database
    .prepare(`${RESERVATION_SELECT} WHERE r.access_token_hash = ?`)
    .get(hashLookupValue(token)) as ReservationDetail | undefined;
}

export type AvailableSlotRow = {
  id: string;
  location_id: string;
  location_name: string;
  location_region: string;
  item_id: string;
  item_name: string;
  item_type: string;
  item_capacity: number;
  scheduled_start: string;
  scheduled_end: string;
  status: string;
  source_reservation_number: string;
};

export function getAvailableSlots() {
  return database
    .prepare(
      `
      SELECT s.id, s.location_id, l.name AS location_name,
        l.region AS location_region, s.item_id, i.name AS item_name,
        i.item_type, i.capacity AS item_capacity, s.scheduled_start,
        s.scheduled_end, s.status,
        source.reservation_number AS source_reservation_number
      FROM inventory_slots s
      JOIN locations l ON l.id = s.location_id
      JOIN inventory_items i ON i.id = s.item_id
      JOIN reservations source ON source.id = s.released_from_reservation_id
      WHERE s.status = 'AVAILABLE'
      ORDER BY s.scheduled_start, l.name, i.name
    `,
    )
    .all() as AvailableSlotRow[];
}

export function getLocations() {
  return database
    .prepare("SELECT * FROM locations ORDER BY name")
    .all() as Array<{
    id: string;
    name: string;
    region: string;
    time_zone: string;
  }>;
}

export function getOverviewMetrics(locationIds?: string[]) {
  const condition =
    locationIds && locationIds.length
      ? `WHERE location_id IN (${locationIds.map(() => "?").join(",")})`
      : "";
  const params = locationIds ?? [];
  const reservation = database
    .prepare(
      `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'UNCONFIRMED' THEN 1 ELSE 0 END) AS unconfirmed,
        SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
        SUM(CASE WHEN status = 'NO_SHOW' THEN 1 ELSE 0 END) AS no_show
      FROM reservations ${condition}
    `,
    )
    .get(...params) as {
    total: number;
    unconfirmed: number;
    confirmed: number;
    cancelled: number;
    no_show: number;
  };
  const inventory = database
    .prepare(
      `
      SELECT
        SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available,
        SUM(CASE WHEN status = 'REBOOKED' THEN 1 ELSE 0 END) AS rebooked
      FROM inventory_slots ${condition}
    `,
    )
    .get(...params) as {
    available: number;
    rebooked: number;
  };
  const exception = database
    .prepare(
      `
      SELECT COUNT(*) AS pending_exceptions
      FROM exception_requests ex
      JOIN reservations r ON r.id = ex.reservation_id
      ${condition ? condition.replaceAll("location_id", "r.location_id") : ""}
      ${condition ? "AND" : "WHERE"} ex.status = 'PENDING'
    `,
    )
    .get(...params) as { pending_exceptions: number };
  const reminder = database
    .prepare(
      `
      SELECT
        SUM(CASE WHEN rem.status = 'FAILED' THEN 1 ELSE 0 END)
          AS failed_reminders
      FROM reminders rem
      JOIN reservations r ON r.id = rem.reservation_id
      ${condition ? condition.replaceAll("location_id", "r.location_id") : ""}
    `,
    )
    .get(...params) as { failed_reminders: number };
  return { ...reservation, ...inventory, ...exception, ...reminder };
}

export type StaffReservationRow = ReservationDetail & {
  masked_visitor_name: string;
  masked_visitor_email: string;
};

function maskName(name: string) {
  return name
    .split(" ")
    .map(
      (part) => `${part.charAt(0)}${"•".repeat(Math.max(part.length - 1, 2))}`,
    )
    .join(" ");
}

function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  const [domainName, suffix] = domain.split(".");
  return `${local.charAt(0)}•••@${domainName.charAt(0)}••••••.${suffix}`;
}

export function getStaffDashboard(
  filters: {
    from?: string;
    to?: string;
    location?: string;
    reservationStatus?: string;
    reminderStatus?: string;
    inventoryStatus?: string;
    exceptionStatus?: string;
  },
  session: OperationalSession,
) {
  const conditions: string[] = [];
  const params: Array<string> = [];
  if (session.locationIds.length) {
    conditions.push(
      `r.location_id IN (${session.locationIds.map(() => "?").join(",")})`,
    );
    params.push(...session.locationIds);
  }
  if (filters.from) {
    conditions.push("r.scheduled_start >= ?");
    params.push(`${filters.from}T00:00:00.000Z`);
  }
  if (filters.to) {
    conditions.push("r.scheduled_start <= ?");
    params.push(`${filters.to}T23:59:59.999Z`);
  }
  if (filters.location && session.locationIds.includes(filters.location)) {
    conditions.push("r.location_id = ?");
    params.push(filters.location);
  }
  if (filters.reservationStatus) {
    conditions.push("r.status = ?");
    params.push(filters.reservationStatus);
  }
  if (filters.reminderStatus) {
    conditions.push("rem.status = ?");
    params.push(filters.reminderStatus);
  }
  if (filters.inventoryStatus) {
    conditions.push("s.status = ?");
    params.push(filters.inventoryStatus);
  }
  if (filters.exceptionStatus) {
    conditions.push("ex.status = ?");
    params.push(filters.exceptionStatus);
  }
  const rows = database
    .prepare(
      `${RESERVATION_SELECT}
       ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
       ORDER BY r.scheduled_start, r.reservation_number`,
    )
    .all(...params) as ReservationDetail[];

  return {
    metrics: getOverviewMetrics(session.locationIds),
    reservations: rows.map((row) => ({
      ...row,
      masked_visitor_name: maskName(row.visitor_name),
      masked_visitor_email: maskEmail(row.visitor_email),
    })),
  };
}

export type ExceptionDetail = {
  id: string;
  reservation_id: string;
  status: string;
  prior_reservation_status: string;
  eligibility_reason: string;
  visitor_note: string | null;
  submitted_at: string;
  decided_at: string | null;
  decided_by: string | null;
  decision_reason: string | null;
  reservation_number: string;
  location_id: string;
  location_name: string;
  item_name: string;
  scheduled_start: string;
  cancellation_deadline: string;
  policy_version: string;
  policy_text: string;
  masked_visitor_name: string;
};

const EXCEPTION_SELECT = `
  SELECT ex.*, r.reservation_number, r.location_id, r.scheduled_start,
    r.cancellation_deadline, l.name AS location_name, i.name AS item_name,
    p.version AS policy_version, p.full_text AS policy_text,
    v.first_name || ' ' || v.last_name AS visitor_name
  FROM exception_requests ex
  JOIN reservations r ON r.id = ex.reservation_id
  JOIN locations l ON l.id = r.location_id
  JOIN inventory_items i ON i.id = r.item_id
  JOIN policies p ON p.id = r.policy_id
  JOIN visitors v ON v.id = r.visitor_id
`;

export function getExceptionRequests(session: OperationalSession) {
  const locationFilter = session.locationIds.length
    ? `WHERE r.location_id IN (${session.locationIds.map(() => "?").join(",")})`
    : "";
  const rows = database
    .prepare(
      `${EXCEPTION_SELECT} ${locationFilter}
       ORDER BY CASE ex.status WHEN 'PENDING' THEN 0 ELSE 1 END, ex.submitted_at DESC`,
    )
    .all(...session.locationIds) as Array<
    Omit<ExceptionDetail, "masked_visitor_name"> & { visitor_name: string }
  >;
  return rows.map((row) => ({
    ...row,
    masked_visitor_name: maskName(row.visitor_name),
  }));
}

export function getExceptionRequest(id: string, session: OperationalSession) {
  const row = database
    .prepare(`${EXCEPTION_SELECT} WHERE ex.id = ?`)
    .get(id) as
    | (Omit<ExceptionDetail, "masked_visitor_name"> & { visitor_name: string })
    | undefined;
  if (!row || !session.locationIds.includes(row.location_id)) return undefined;
  return { ...row, masked_visitor_name: maskName(row.visitor_name) };
}

export type AuditRow = {
  id: number;
  occurred_at: string;
  actor_id: string;
  actor_type: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  location_id: string | null;
  previous_value: string | null;
  new_value: string | null;
  policy_version: string | null;
  result: string;
  metadata: string;
  previous_hash: string;
  event_hash: string;
};

export function getAuditEvents(
  filters: { eventType?: string; actorType?: string },
  session: OperationalSession,
) {
  const conditions: string[] = [];
  const params: string[] = [];
  if (session.role !== "demo_presenter") {
    conditions.push(
      `(location_id IN (${session.locationIds.map(() => "?").join(",")})
        OR actor_id = ?
        OR (entity_type = 'ACCESS' AND location_id IS NULL))`,
    );
    params.push(...session.locationIds, session.accountId);
  }
  if (filters.eventType) {
    conditions.push("event_type = ?");
    params.push(filters.eventType);
  }
  if (filters.actorType) {
    conditions.push("actor_type = ?");
    params.push(filters.actorType);
  }
  return database
    .prepare(
      `
      SELECT * FROM audit_events
      ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
       ORDER BY occurred_at DESC, id DESC LIMIT 250
    `,
    )
    .all(...params) as AuditRow[];
}

export function getAuditEventTypes() {
  return database
    .prepare("SELECT DISTINCT event_type FROM audit_events ORDER BY event_type")
    .all() as Array<{ event_type: string }>;
}

export function verifyAuditChain() {
  const rows = database
    .prepare("SELECT * FROM audit_events ORDER BY id")
    .all() as AuditRow[];
  let previousHash = "GENESIS";
  for (const row of rows) {
    const input: AuditInput = {
      actorId: row.actor_id,
      actorType: row.actor_type,
      eventType: row.event_type,
      entityType: row.entity_type,
      entityId: row.entity_id,
      locationId: row.location_id,
      previousValue: row.previous_value ? JSON.parse(row.previous_value) : null,
      newValue: row.new_value ? JSON.parse(row.new_value) : null,
      policyVersion: row.policy_version,
      result: row.result,
      metadata: JSON.parse(row.metadata),
    };
    const expected = auditHash(
      previousHash,
      row.occurred_at,
      input,
      row.previous_value,
      row.new_value,
      row.metadata,
    );
    if (row.previous_hash !== previousHash || row.event_hash !== expected) {
      return { valid: false, count: rows.length, brokenAt: row.id };
    }
    previousHash = row.event_hash;
  }
  return { valid: true, count: rows.length, brokenAt: null };
}

export function getSeedSummary() {
  const total = (
    database.prepare("SELECT COUNT(*) AS count FROM reservations").get() as {
      count: number;
    }
  ).count;
  const buckets = database
    .prepare(
      `
      SELECT scenario_bucket, COUNT(*) AS count
      FROM reservations GROUP BY scenario_bucket ORDER BY scenario_bucket
    `,
    )
    .all() as Array<{ scenario_bucket: ScenarioBucket; count: number }>;
  return { total, buckets };
}

export function getDemoState(key: string) {
  return (
    database.prepare("SELECT value FROM demo_state WHERE key = ?").get(key) as
      { value: string } | undefined
  )?.value;
}

export function setDemoState(key: string, value: string) {
  database
    .prepare(
      `
      INSERT INTO demo_state (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `,
    )
    .run(key, value);
}

export function resetDemoDatabase() {
  database.pragma("foreign_keys = OFF");
  try {
    database
      .transaction(() => {
        dropAllUserTables(database);
        database.exec(CREATE_SCHEMA);
        database
          .prepare(
            "INSERT INTO demo_state (key, value) VALUES ('schema_version', '4')",
          )
          .run();
        seed(database);
      })
      .immediate();
  } finally {
    database.pragma("foreign_keys = ON");
  }
}

export function recordAccessEvent(input: {
  actorId: string;
  actorType: string;
  eventType: string;
  result: string;
  entityId?: string;
  locationId?: string | null;
  reason?: string;
}) {
  appendAudit(database, {
    actorId: input.actorId,
    actorType: input.actorType,
    eventType: input.eventType,
    entityType: "ACCESS",
    entityId: input.entityId ?? "session",
    locationId: input.locationId,
    previousValue: null,
    newValue: null,
    policyVersion: null,
    result: input.result,
    metadata: input.reason ? { reason: input.reason } : {},
  });
}

export function randomId(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

export function newReservationNumber() {
  let number = "";
  do {
    number = `RES-${Math.floor(2000 + Math.random() * 7000)}`;
  } while (
    database
      .prepare("SELECT 1 FROM reservations WHERE reservation_number = ?")
      .get(number)
  );
  return number;
}

export function newCancellationNumber() {
  return `CAN-${Math.floor(100000 + Math.random() * 800000)}`;
}
