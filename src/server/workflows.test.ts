import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { VisitorSession } from "@/lib/domain";

vi.mock("server-only", () => ({}));

let data: typeof import("@/server/database");
let workflows: typeof import("@/server/workflows");

const visitorSession: VisitorSession = {
  kind: "visitor",
  role: "visitor",
  reservationId: "res-primary",
  visitorId: "visitor-jamie",
  displayName: "Jamie Carter",
};

beforeAll(async () => {
  vi.stubEnv("DATABASE_PATH", ":memory:");
  delete (
    globalThis as typeof globalThis & {
      vrmDatabase?: unknown;
    }
  ).vrmDatabase;
  vi.resetModules();
  data = await import("@/server/database");
  workflows = await import("@/server/workflows");
});

beforeEach(() => {
  data.resetDemoDatabase();
});

describe("controlled cancellation and release", () => {
  it("rolls back every cancellation effect when release fails", () => {
    data.setDemoState("release_failure", "true");

    expect(() =>
      workflows.cancelReservation("res-primary", true, visitorSession),
    ).toThrow(/No cancellation changes were saved/);

    const reservation = data.getReservation("res-primary");
    expect(reservation?.status).toBe("UNCONFIRMED");
    expect(reservation?.inventory_status).toBe("RESERVED");
    expect(
      data.database
        .prepare(
          "SELECT COUNT(*) AS count FROM cancellation_transactions WHERE reservation_id = ?",
        )
        .get("res-primary"),
    ).toEqual({ count: 0 });
  });

  it("makes repeated cancellation requests idempotent", () => {
    const first = workflows.cancelReservation(
      "res-primary",
      true,
      visitorSession,
    );
    const second = workflows.cancelReservation(
      "res-primary",
      true,
      visitorSession,
    );

    expect(second.confirmationNumber).toBe(first.confirmationNumber);
    expect(
      data.database
        .prepare(
          "SELECT COUNT(*) AS count FROM cancellation_transactions WHERE reservation_id = ?",
        )
        .get("res-primary"),
    ).toEqual({ count: 1 });
    expect(
      data.database
        .prepare(
          "SELECT COUNT(*) AS count FROM audit_events WHERE event_type = 'INVENTORY_RELEASED' AND entity_id = 'slot-primary'",
        )
        .get(),
    ).toEqual({ count: 1 });
  });

  it("keeps cancellation complete when simulated notification delivery fails", () => {
    data.setDemoState("notification_failure", "true");

    workflows.cancelReservation("res-primary", true, visitorSession);

    expect(data.getReservation("res-primary")?.status).toBe("CANCELLED");
    expect(
      data.database
        .prepare(
          "SELECT status FROM action_notifications WHERE reservation_id = ?",
        )
        .get("res-primary"),
    ).toEqual({ status: "FAILED" });
  });
});

describe("relative primary seed", () => {
  it("loads the exact fixed distribution across all eight scenario buckets", () => {
    expect(data.getSeedSummary()).toEqual({
      total: 20,
      buckets: [
        { scenario_bucket: "CANCELLED_AVAILABLE", count: 1 },
        { scenario_bucket: "CANCELLED_REBOOKED", count: 1 },
        { scenario_bucket: "COMPLETED", count: 1 },
        { scenario_bucket: "CONFIRMED_UPCOMING", count: 8 },
        { scenario_bucket: "ELIGIBLE_CANCELLATION", count: 2 },
        { scenario_bucket: "LATE_CANCELLATION_EXCEPTION", count: 1 },
        { scenario_bucket: "NO_SHOW", count: 1 },
        { scenario_bucket: "UNCONFIRMED_UPCOMING", count: 5 },
      ],
    });
  });

  it("keeps the primary reservation at Saturday 10 a.m. Eastern year-round", () => {
    const reservation = data.getReservation("res-primary");
    expect(reservation).toBeDefined();

    const format = (value: string) =>
      Object.fromEntries(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/New_York",
          weekday: "short",
          hour: "numeric",
          hourCycle: "h23",
        })
          .formatToParts(new Date(value))
          .filter((part) => part.type !== "literal")
          .map((part) => [part.type, part.value]),
      );

    expect(format(reservation!.scheduled_start)).toMatchObject({
      weekday: "Sat",
      hour: "10",
    });
    expect(format(reservation!.cancellation_deadline)).toMatchObject({
      weekday: "Fri",
      hour: "10",
    });
  });
});
