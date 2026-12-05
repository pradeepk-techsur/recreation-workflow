export function formatDateTime(value: string, timeZone?: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

export function formatDate(value: string, timeZone?: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone,
  }).format(new Date(value));
}

export function titleCase(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const auditLabels: Record<string, string> = {
  DEMO: "System",
  DEMO_INITIALIZED: "Environment initialized",
  DEMO_PRESENTER: "Administrator",
  SIMULATED_NOTIFICATION_FAILED: "Notification failed",
  SIMULATED_NOTIFICATION_SENT: "Notification sent",
  SIMULATION_MODE_CHANGED: "Delivery mode changed",
};

export function displayAuditLabel(value: string) {
  return auditLabels[value] ?? titleCase(value);
}

function cleanAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanAuditValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !["simulated", "synthetic"].includes(key))
        .map(([key, item]) => [key, cleanAuditValue(item)]),
    );
  }
  if (typeof value === "string") {
    if (value.toLowerCase() === "demo_presenter") return "administrator";
    return value
      .replaceAll(/simulated/gi, "")
      .replaceAll(/synthetic/gi, "")
      .replaceAll(/demonstration/gi, "")
      .replaceAll(/\s{2,}/g, " ")
      .trim();
  }
  return value;
}

export function formatAuditValue(value: string | null) {
  if (!value) return "—";
  try {
    return JSON.stringify(cleanAuditValue(JSON.parse(value)));
  } catch {
    return String(cleanAuditValue(value));
  }
}

export function truncateHash(value: string) {
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}
