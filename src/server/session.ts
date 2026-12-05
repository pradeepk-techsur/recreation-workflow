import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type {
  DemoSession,
  OperationalRole,
  OperationalSession,
  VisitorSession,
} from "@/lib/domain";
import { OPERATIONAL_ROLES } from "@/lib/domain";

const COOKIE_NAME = "vrm-demo-session";
const secret =
  process.env.SESSION_SECRET ??
  "local-demo-only-change-before-sharing-this-application";

function sign(payload: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function encode(session: DemoSession) {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function decode(value?: string): DemoSession | null {
  if (!value) return null;
  const [payload, suppliedSignature] = value.split(".");
  if (!payload || !suppliedSignature) return null;
  const expected = Buffer.from(sign(payload));
  const supplied = Buffer.from(suppliedSignature);
  if (
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as DemoSession;
    if (
      parsed.kind === "visitor" &&
      parsed.role === "visitor" &&
      parsed.reservationId &&
      parsed.visitorId
    ) {
      return parsed;
    }
    if (
      parsed.kind === "operational" &&
      parsed.accountId &&
      parsed.displayName &&
      OPERATIONAL_ROLES.includes(parsed.role as OperationalRole) &&
      Array.isArray(parsed.locationIds)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function getSession() {
  const store = await cookies();
  return decode(store.get(COOKIE_NAME)?.value);
}

async function writeSession(session: DemoSession) {
  const store = await cookies();
  store.set(COOKIE_NAME, encode(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.SESSION_COOKIE_SECURE === "true",
    path: "/",
    maxAge: 60 * 60 * 8,
    priority: "high",
  });
}

export async function setVisitorSession(
  session: Omit<VisitorSession, "kind" | "role">,
) {
  await writeSession({ kind: "visitor", role: "visitor", ...session });
}

export async function setOperationalSession(
  session: Omit<OperationalSession, "kind">,
) {
  await writeSession({ kind: "operational", ...session });
}

export async function clearSession() {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function requireVisitorSession() {
  const session = await getSession();
  if (!session || session.kind !== "visitor") {
    throw new Error("Open your reservation to continue.");
  }
  return session;
}

export async function requireOperationalSession(
  allowedRoles?: OperationalRole[],
) {
  const session = await getSession();
  if (!session || session.kind !== "operational") {
    throw new Error("Operational sign-in is required.");
  }
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    throw new Error("Your role is not authorized for this action.");
  }
  return session;
}
