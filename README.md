# Visitor Reservation Management

Visitor Reservation Management (VRM) is a demonstration-grade application that
proves the complete recovery loop:

**Remind → Confirm or Cancel → Release → Rebook → Track**

The canonical scenario uses reservation `RES-1042`, Jamie Carter, a single
kayak, and Lakeview Recreation Center. Every person, contact value, message,
reservation, and integration is synthetic. The application does not call a real
identity, notification, payment, or reservation service.

`01-PRD.pdf` is the authoritative product specification.
The superseded campsite specification is retained in `docs/archive/` for
historical reference only.

## Included capabilities

- Exactly 20 relative-date seed reservations across eight required scenario buckets
- Reservation-number plus verification-value lookup and opaque secure-link access
- Reservation details, reminder status, deadline, and full policy display
- Explicit confirmation and cancellation workflows
- Atomic cancellation and inventory release with idempotent duplicate handling
- Direct, conflict-safe rebooking by a second simulated visitor
- Simulated reminder and action-notification delivery, failure, and retry
- Location-scoped staff operations with all six required filters
- Manager-only exception decisions with a mandatory reason
- Append-only SHA-256 hash-chained audit history
- Presenter reset to an exact canonical state
- Carbon Design System v11, responsive layouts, and WCAG 2.1 AA practices

## Run locally

Requirements: Node.js 24 and npm.

```bash
npm install
copy .env.example .env.local
npm run dev
```

On macOS or Linux, use `cp .env.example .env.local`.

Open [http://localhost:3000](http://localhost:3000). The SQLite database is
created and seeded automatically.

## Run with Docker

```bash
docker compose up --build
```

The application runs as a non-root user and stores SQLite data in the
`recreation-data` volume.

## Demonstration walkthrough

1. Open **Staff sign in**, choose **Demo Presenter**, and reset the baseline.
2. Sign out and look up `RES-1042` with last name `Carter`.
3. Review the sent reminder, Friday deadline, and cancellation policy.
4. Cancel the reservation and show the atomic cancellation/release result.
5. Open **Available inventory** and reserve the released single kayak.
6. Sign in as **Alex Parker — authorized manager**.
7. Show the rebooked state in **Operations**, the pending policy exception, and
   the verified chain in **Audit**.

The opaque-link demonstration URL is:

```text
/access/secure-res-1042-token
```

## Commands

```bash
npm run dev          # Development server
npm run format       # Format source and configuration
npm run format:check # Verify formatting
npm run lint         # ESLint
npm run typecheck    # TypeScript without emitting files
npm test             # Vitest domain tests
npm run build        # Production build
npm run test:e2e     # Playwright workflow and axe tests
npm run check        # Full static, unit, and production-build gate
```

Install the Playwright browser once:

```bash
npx playwright install chromium
```

## Architecture

- Next.js 16 App Router, React 19, and TypeScript
- Server Components with narrowly scoped Carbon client components
- Validated and independently authorized Server Actions
- SQLite through `better-sqlite3`, WAL mode, immediate transactions
- Carbon Design System v11 and local IBM Plex assets
- Zod, Vitest, Playwright, and axe
- Docker standalone output and a persistent data volume

Cancellation and inventory release commit in one immediate transaction.
Reservation version checks and conditional inventory updates prevent stale or
duplicate writes. Simulated notification delivery occurs after that transaction,
so delivery failure never reverses a completed cancellation.

Visitor sessions are scoped to one reservation. Operational sessions are signed,
HTTP-only, same-site cookies and include role and location scope. Authorization
is repeated inside every mutation because Server Actions remain directly
reachable POST endpoints.

## Health check

`GET /api/health` verifies database connectivity, seed availability, and
audit-chain integrity.

## Production boundary

This is not a production booking platform. Replace simulated authentication and
all integration boundaries, complete formal accessibility and security
assessments, and implement production encryption and operational controls before
adapting any part of the demonstration for real users.
