import { NextResponse } from "next/server";
import { database, getSeedSummary, verifyAuditChain } from "@/server/database";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    database.prepare("SELECT 1").get();
    const audit = verifyAuditChain();
    const seed = getSeedSummary();
    return NextResponse.json(
      {
        status: audit.valid && seed.total >= 20 ? "ok" : "degraded",
        database: "connected",
        audit,
        reservations: seed.total,
      },
      { status: audit.valid && seed.total >= 20 ? 200 : 503 },
    );
  } catch {
    return NextResponse.json(
      { status: "error", database: "unavailable" },
      { status: 503 },
    );
  }
}
