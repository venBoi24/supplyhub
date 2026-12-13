# Delivery Phases 4–8 — Migration Review, Isolated Database and Phase 8 Test Plan

**Status:** Prepared, nothing applied. `20261213010000_delivery_pickup_tracking_disputes` is **not**
applied to any database, the application is stopped, and no production test run has happened.
**Date:** 2026-12-13.
**Requirements source:** `SupplyHub_Delivery_Management_8_Phase_Master_Plan.md` (repo root, untracked).
**Migration under review:** `prisma/migrations/20261213010000_delivery_pickup_tracking_disputes/migration.sql`.

---

## 0. Constraints in force

- No production or shared-database migration, no deploy, no commit/push/merge.
- Phase 8 runs only against a database that is physically separate from the production Supabase project.
- The existing Seller account and George (`george@gmail.com`) are reused as-is. Neither is created,
  reset, re-dressed, or re-approved for testing. George stays `PENDING`/`OFFLINE` until the test itself
  legitimately needs him online, and even then his stored status is changed only inside the isolated clone
  (never production).
- No new Seller or Independent Delivery Person account is created. Buyer test account(s) are permitted
  by master plan §1.2 and Phase 8 **only inside the isolated environment**.

## 1. Current database target (why production stays untouched)

`GET /` aside, every server call uses `getDatabase()` from `src/server/db/client.ts`, which resolves
`DATABASE_URL` through `resolveDatabaseUrl()` (`src/lib/config/database-url.ts`). The repository's own
`.env` points at the production Supabase session pooler
(`aws-0-eu-west-1.pooler.supabase.com`). There is no separate development database, so **any** run of
matching, seeding, or E2E against the current `.env` writes production. That is the reason the app stays
stopped until the configuration in §3 is in place.

Read-only audit result for the new objects: `shipment_pickup_confirmations`, `shipment_location_pings`,
`delivery_disputes`, `delivery_proofs.recipient_user_id`, `delivery_fee_records.transaction_reference`,
`ShipmentStatus.ARRIVED_AT_DESTINATION`, `AuditAction.SHIPMENT_PICKUP_CONFIRMED` and
`PickupConfirmationParty` are all **absent** from the live database. `DeliveryDisputeStatus` and
`DeliveryDisputeParty` already exist (M1 core).

## 2. Migration review — `20261213010000_delivery_pickup_tracking_disputes`

### 2.1 Contents

| Object | Change | Schema counterpart |
| --- | --- | --- |
| `ShipmentStatus` | `ADD VALUE 'ARRIVED_AT_DESTINATION' BEFORE 'DELIVERED'` | `prisma/schema.prisma` enum order |
| `AuditAction` | `ADD VALUE 'SHIPMENT_PICKUP_CONFIRMED'` | `AuditAction` |
| `PickupConfirmationParty` | new enum (`SELLER`,`COURIER`) | `PickupConfirmationParty` |
| `delivery_proofs` | new **nullable** `recipient_user_id UUID` | `DeliveryProof.recipientUserId` |
| `delivery_fee_records` | new **nullable** `transaction_reference VARCHAR(120)` | `DeliveryFeeRecord.transactionReference` |
| `shipment_pickup_confirmations` | new table | `ShipmentPickupConfirmation` |
| `shipment_location_pings` | new table | `ShipmentLocationPing` |
| `delivery_disputes` | new table | `DeliveryDispute` |

Purely additive: two enum values, one new enum type, two nullable columns, three new tables, five indexes,
seven foreign keys. No `ALTER COLUMN`, no `DROP`, no data rewrite, no constraint changed on an existing
table.

### 2.2 Enum compatibility

- `ADD VALUE` is allowed inside a transaction on PostgreSQL 12+ (the clone will be PG 16). The new
  `ARRIVED_AT_DESTINATION` value is **not inserted by this file**, which is what PostgreSQL requires when
  the enum change and the row using it would share one transaction.
- `BEFORE 'DELIVERED'` keeps the runtime enum order identical to `schema.prisma`; Prisma `migrate diff`
  will therefore report no drift after apply.
- Existing rows are unaffected: adding a value does not rewrite the type, and no existing status string
  changes meaning. Every status gate in `src/server/delivery/transitions.ts` was written to include the
  new value explicitly, so a database without it simply refuses those transitions (the pre-migration
  behaviour), with no misrouting.

### 2.3 Nullability and backward compatibility against existing rows

- Both new columns are nullable with no default and no backfill. Every existing `delivery_proofs` and
  `delivery_fee_records` row remains valid:
  - `recipient_user_id` NULL on legacy proofs is expected; the completion-code generator always writes it
    for new codes (`requestCompletionOtp` binds `shipment.order.customerId`).
  - `transaction_reference` NULL means "no reference recorded"; the courier form and Zod schema cap it at
    120 characters, so the DB `VARCHAR(120)` cannot be exceeded by the app.
- `delivery_disputes.updated_at` is `NOT NULL` **without** a default, which matches Prisma's `@updatedAt`
  (Prisma always supplies the value). This is the same shape as other `@updatedAt` tables in the schema;
  no application insert can omit it.
- No default means the migration cannot fail on existing rows in the two altered tables.

### 2.4 Referential integrity and delete behaviour

| Constraint | Behaviour | Why |
| --- | --- | --- |
| pickup → `shipments` | `CASCADE` | handover rows are meaningless without the shipment |
| pickup → `users` (actor) | `RESTRICT` | an audit participant must not vanish |
| ping → `shipments` | `CASCADE` | location trail dies with the shipment |
| ping → `courier_profiles` | `CASCADE` | same |
| dispute → `shipments` | `RESTRICT` | a dispute blocks hard-deletion of its shipment (shipments are never hard-deleted in this app) |
| dispute → `users` (opener) | `RESTRICT` | who raised it stays attributable |
| dispute → `users` (resolver) | `SET NULL` | resolution stays, resolver identity may be removed |

`assignment_id` on pickup confirmations and location pings is deliberately **not** a foreign key: it
mirrors the schema (no relation declared) and tolerates an assignment row being closed without touching the
evidence. The app always writes it from the server-side assignment, never from the client.

### 2.5 Indexes

- `UNIQUE (shipment_id, party)` — makes each side's confirmation idempotent; supports
  `createMany({ skipDuplicates: true })` in `confirmPickup`.
- `(shipment_id, recorded_at)` — buyer/seller latest-fix reads.
- `(recorded_at)` — the 7-day retention delete in `pruneLocationHistory`.
- `(shipment_id, status)` — shipment detail page dispute list.
- `(status, created_at)` — the admin open-dispute queue.

### 2.6 Preflight of the file itself

- No UTF-8 BOM (first bytes `2d 2d 20` = `-- `).
- ASCII-clean (the only non-ASCII migration files in the repo are the two historical `20261208*` files).
- Every referenced table (`shipments`, `users`, `courier_profiles`) and enum exists in migrations applied
  through `20261213000000`.

### 2.7 Verdict

**Safe to apply to an isolated PostgreSQL 12+ database whose history is at `20261213000000`.** It is not
safe to run against production (policy, not SQL), and it is not for a database created by `migrate dev`
state rewrites — apply with `migrate deploy` only.

Residual notes, not defects:
- Until applied, the app's new features raise "relation does not exist" for their own reads/writes; the
  matching sweep itself does **not** depend on them (location retention is now best-effort, see §2.8).
- No automatic expiry of `delivery_disputes.status` — resolution is always an explicit admin action.

### 2.8 Gap fixed during this audit

`pruneLocationHistory()` existed but nothing called it, so ping rows had no retention. It is now invoked
from both delivery sweep entry points (`src/server/delivery/matching-background.ts` and
`GET /api/delivery/matching/cron`) through `pruneLocationHistoryBestEffort()`, which logs and returns 0
if the pings table is not deployed yet — so an unmigrated database cannot take the matching sweep down.
Pinned in `tests/unit/delivery-location-publishing.test.ts`.

## 3. Exact isolated database configuration

### 3.1 Recommended: full clone of the current database (local PostgreSQL 16)

Phase 8 forbids creating a Seller or Independent Delivery Person account, and the isolated database starts
empty of them. The compliant way to test with *the existing* accounts is a **read-only clone**: dump the
production database, restore it into an isolated instance, and run everything against the clone. The
original is read once and never written.

```bash
# 1. Read the production host (read-only; no writes)
#    DATABASE_URL from .env points at the session pooler, port 5432.

# 2. Dump production (read-only on the source)
pg_dump --format=custom --no-owner --no-acl "$PROD_SESSION_URL" > supplyhub-live-20261213.dump

# 3. Create the isolated database on local PostgreSQL 16
createdb -h 127.0.0.1 -U postgres supplyhub_delivery_test
pg_restore --no-owner --no-acl -d "postgresql://postgres:<local-password>@127.0.0.1:5432/supplyhub_delivery_test" supplyhub-live-20261213.dump
```

The dump contains the full `_prisma_migrations` history, so the clone starts exactly where production is
and only `20261213010000` is pending. Keep the dump on the local machine, never in the repo, and delete it
after the test window.

### 3.2 Alternative: a separate Supabase project

Same dump into a dedicated free project. Use its **session pooler** string (port 5432) for
`DATABASE_URL`; `resolveMigrationDatabaseUrl()` rewrites pooler hosts to port 5432 for migrations, and the
transaction pooler (6543) is incompatible with advisory-lock migrations.

### 3.3 Environment block (only these keys change)

```dotenv
# Isolated clone — never the production pooler
DATABASE_URL="postgresql://postgres:<local-password>@127.0.0.1:5432/supplyhub_delivery_test?schema=public"

# Integration suites (checkout/payments/legal-acceptance skip when unset)
TEST_DATABASE_URL="postgresql://postgres:<local-password>@127.0.0.1:5432/supplyhub_delivery_test?schema=public"

# Local mail catcher so completion codes and notifications never leave the machine
SMTP_HOST="127.0.0.1"
SMTP_PORT="1025"
EMAIL_FROM="SupplyHub Test <no-reply@supplyhub.test>"

# Serverless-style sweeper entry point, if exercising the cron route instead of the inline scheduler
DELIVERY_CRON_SECRET="local-test-secret-at-least-16-chars"

# Leave the inline scheduler on for local E2E (default "auto")
DELIVERY_MATCHING_SCHEDULER="auto"
```

Keep `AUTH_SECRET` as-is (local only). Do **not** point `LYNXPAY_*` at live keys for the clone; Phase 8
scenario A uses a seeded `PAID` order (fixture) rather than a live payment, and payment integration suites
already skip without `TEST_DATABASE_URL`.

Loopback URLs are passed through untransformed (`isLoopbackDatabaseUrl`), so no `sslmode` is injected and
no Supabase rewriting happens locally.

### 3.4 Target verification and apply

```bash
# The URL printed by status must be the clone, and no migration may be failed
npx prisma migrate status

# Apply only the prepared migration (additive)
npx prisma migrate deploy

# Confirm: only 20261213010000 was applied, history clean
npx prisma migrate status
```

Guardrail: run `npx prisma migrate status` with the isolated `DATABASE_URL` **exported in the same shell**
as the deploy; never rely on a previously sourced production `.env`.

### 3.5 Post-apply verification (read-only SQL)

```sql
select enum_range(null::"ShipmentStatus");             -- contains ARRIVED_AT_DESTINATION before DELIVERED
select enum_range(null::"PickupConfirmationParty");    -- SELLER, COURIER
select count(*) from "shipment_pickup_confirmations";  -- 0
select count(*) from "shipment_location_pings";        -- 0
select count(*) from "delivery_disputes";              -- 0
select count(*) from "delivery_proofs" where "recipient_user_id" is not null; -- 0 on legacy rows
```

### 3.6 Running the app against the clone

```bash
npm run dev   # with the §3.3 environment exported
```

- The inline scheduler is active (non-Vercel, default `auto`); it now touches only the clone.
- `next.config.ts` `CAMERA_ROUTES` / `allowedDevOrigins` apply as usual for the two-device checks.
- Revert `.env` to the production values only after the app is stopped and the test window is closed; never
  leave a stopped app pointing at production untouched, and never start it "to check" with the live URL.

### 3.7 Teardown

```bash
dropdb -h 127.0.0.1 -U postgres supplyhub_delivery_test
rm supplyhub-live-20261213.dump
```

## 4. Accounts for Phase 8

| Role | Selection | Status |
| --- | --- | --- |
| Seller | **kim360@gmail.com** ("ven ltd"), `APPROVED` / verification `APPROVED`, 0 products/orders/shipments | reuse via clone |
| Independent Delivery Person | **George (`george@gmail.com`)** | reuse via clone; currently `COURIER`, availability `OFFLINE`, `locationConsentAt` NULL, `vendorId` NULL; stored status untouched until an isolated test legitimately needs him online |
| Buyer | **none exist** — the read-only audit found `CUSTOMER` count **0** | cannot be selected now; master plan §1.2 / Phase 8 permits creating buyer test account(s) **only in the isolated environment**, after §3 exists |

## 5. Phase 8 test plan

### 5.1 Already executed (this workspace, no database)

- `npm run typecheck` — clean.
- `npm run lint` — 0 errors (pre-existing warnings only).
- `npm run test` — 1650 passed / 22 skipped (database-backed suites skip because `TEST_DATABASE_URL` is
  unset).
- `npm run build` — production build succeeds.
- Delivery unit suites pin the server gates: pickup two-party rule, transition gates (arrival, proof, fee,
  stale write), matching policy/ranks/TTL, assignment concurrency, location publish/privacy/retention,
  completion OTP (rate/attempts/single-use/cross-shipment), disputes authorization, admin opaque payload,
  cron secret.

### 5.2 Integration suite to add after §3 (`tests/integration/delivery-phase8.test.ts`)

Follow the existing pattern (`describe.runIf(Boolean(process.env.TEST_DATABASE_URL))`, direct
`PrismaClient` + `PrismaPg`, own rows, cleanup; additionally refuse to run if `TEST_DATABASE_URL` equals the
production host, as `legal-acceptance.test.ts` does):

1. Checkout → shipment propagation: `DELIVERY` becomes `SUPPLYHUB_COURIER`/`DELIVERY`/`PENDING`;
   `PICKUP` becomes `SELLER`/`STORE_PICKUP`/`READY_FOR_PICKUP`; shipping allocation unchanged.
2. Two-party pickup against real constraints: first confirmation stays `ARRIVED_AT_PICKUP`; second moves
   to `PICKED_UP`; duplicate party insert violates the unique index.
3. Matching claim: two concurrent `startMatching` calls yield one active assignment (partial unique index).
4. Offer expiry sweep: lapsed automatic offer becomes `EXPIRED`, shipment back to `READY_FOR_PICKUP`,
   next candidate offered.
5. Location: publish outside the window rejected; consent stamped once; retention deletes only older rows.
6. Completion OTP: fee/arrival gates, cross-shipment proof rejected, fifth mismatch locks, replay rejected,
   `DELIVERED` closes the assignment and writes history/audit.
7. Fee separation: confirmed fee never changes `orders.total` or vendor subtotals used for commission.
8. Disputes: party derivation, duplicate-open refusal, admin resolve audit.

### 5.3 Playwright E2E (isolated clone + Mailpit + geolocation grant)

- **A. Successful independent delivery** — mapped step-for-step to master plan Phase 8 A; payment step uses
  a seeded `PAID` order. OTP read from Mailpit, not logs.
- **B. Decline/timeout** — first offer declined (and a second run left to expire); next eligible driver is
  offered; only one assignment exists.
- **C. No courier accepts** — with George offline (clone only), buyer/seller show truthful
  searching/pending; no fulfilment switch.
- **D. Self pickup** — collection instructions only; no map, courier, or OTP surfaces.
- **E. Handover mismatch** — one party confirms; stays `ARRIVED_AT_PICKUP`; both see who is outstanding.
- **F. Security** — buyer A cannot open buyer B's shipment; unassigned courier cannot transition or
  publish location; forged handover party rejected; premature OTP request refused; OTP replay and
  brute-force locked; audit rows exist.

### 5.4 Responsive battery

360 / 390 / 768 / 825 / desktop on: buyer tracking page, courier shipment page, seller delivery page,
admin delivery hub, disputes queue, shipment detail. The five docks are already pinned by
`tests/unit/dock-scroll-tuck.test.tsx`; E2E only needs to confirm the new panels render and tuck correctly.

### 5.5 Security review checklist (after E2E)

Object-ownership on every read/write; IDOR on shipment ids; assignment race and late acceptance; offer
replay; OTP hash/TTL/attempt/rate limits and buyer binding; location consent, active-window and retention;
fee integrity (never in totals/commission); Zod bounds on coordinates/references; audit coverage; no
secrets in responses; admin payloads exclude OTP hashes and document keys.

## 6. Remaining blockers before Phase 8 can run

1. Isolated database (clone or separate project) per §3 — not yet provisioned.
2. Buyer account — zero exist; creation allowed only inside the isolated environment per master plan,
   deferred until §3 exists.
3. SMTP catcher (Mailpit) for the completion-code scenario.
4. Owner-provided sign-in credentials for the cloned Seller and George (no secrets in the repo or report).
