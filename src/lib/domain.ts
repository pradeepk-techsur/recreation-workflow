export const OPERATIONAL_ROLES = [
  "site_staff",
  "authorized_manager",
  "demo_presenter",
] as const;

export type OperationalRole = (typeof OPERATIONAL_ROLES)[number];
export type DemoRole = OperationalRole | "visitor";

export type VisitorSession = {
  kind: "visitor";
  role: "visitor";
  reservationId: string;
  visitorId: string;
  displayName: string;
};

export type OperationalSession = {
  kind: "operational";
  role: OperationalRole;
  accountId: string;
  displayName: string;
  locationIds: string[];
};

export type DemoSession = VisitorSession | OperationalSession;

export const RESERVATION_STATUSES = [
  "UNCONFIRMED",
  "CONFIRMED",
  "CANCELLATION_REQUESTED",
  "EXCEPTION_REVIEW",
  "CANCELLED",
  "COMPLETED",
  "NO_SHOW",
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const INVENTORY_STATUSES = [
  "RESERVED",
  "AVAILABLE",
  "REBOOKED",
  "UNAVAILABLE",
] as const;

export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

export const REMINDER_STATUSES = [
  "SCHEDULED",
  "SENT",
  "DELIVERED",
  "FAILED",
] as const;

export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const EXCEPTION_STATUSES = ["PENDING", "APPROVED", "DENIED"] as const;
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];

export const SCENARIO_BUCKETS = [
  "CONFIRMED_UPCOMING",
  "UNCONFIRMED_UPCOMING",
  "ELIGIBLE_CANCELLATION",
  "LATE_CANCELLATION_EXCEPTION",
  "CANCELLED_AVAILABLE",
  "CANCELLED_REBOOKED",
  "COMPLETED",
  "NO_SHOW",
] as const;

export type ScenarioBucket = (typeof SCENARIO_BUCKETS)[number];

export function isOperationalSession(
  session: DemoSession,
): session is OperationalSession {
  return session.kind === "operational";
}

export function titleCase(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
