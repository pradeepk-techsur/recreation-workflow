import { describe, expect, it } from "vitest";
import {
  EXCEPTION_STATUSES,
  INVENTORY_STATUSES,
  OPERATIONAL_ROLES,
  REMINDER_STATUSES,
  RESERVATION_STATUSES,
  SCENARIO_BUCKETS,
  titleCase,
} from "@/lib/domain";

describe("VRM domain vocabulary", () => {
  it("defines only the PRD operational roles", () => {
    expect(OPERATIONAL_ROLES).toEqual([
      "site_staff",
      "authorized_manager",
      "demo_presenter",
    ]);
  });

  it("includes every governed workflow state", () => {
    expect(RESERVATION_STATUSES).toContain("EXCEPTION_REVIEW");
    expect(INVENTORY_STATUSES).toContain("REBOOKED");
    expect(REMINDER_STATUSES).toEqual([
      "SCHEDULED",
      "SENT",
      "DELIVERED",
      "FAILED",
    ]);
    expect(EXCEPTION_STATUSES).toEqual(["PENDING", "APPROVED", "DENIED"]);
  });

  it("defines all eight canonical seed buckets", () => {
    expect(SCENARIO_BUCKETS).toHaveLength(8);
    expect(new Set(SCENARIO_BUCKETS).size).toBe(8);
  });

  it("formats machine states for people", () => {
    expect(titleCase("LATE_CANCELLATION_EXCEPTION")).toBe(
      "Late Cancellation Exception",
    );
  });
});
