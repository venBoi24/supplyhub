# SupplyHub Delivery Management — Implementation Preparation (Pre-Database)

**Status:** Preparation only. No database, schema, migration or application code has been changed.
**Canonical schema source:** `docs/delivery/DATABASE_SCHEMA_PROPOSAL.md` (revision 3).
**Requirements source:** `docs/delivery/README.md`.
**Date:** 2026-11-30.
**Amended 2026-12-16:** the delivery-company concept was withdrawn before it shipped. The "Delivery company"
API contracts, the `requireDeliveryCompany()` / `requireApprovedDeliveryCompany()` guards, the company review
endpoint and the company half of `requireShipmentActor()` are **not** part of the delivered design. SupplyHub
has two delivery actors: an independent driver and a seller-managed driver. Migration
`20261216000000_remove_delivery_company` removed the dormant company tables, columns, enum members and
review-guard function from both the local and Production databases on 2026-12-16; the company-oriented
sections below remain historical preparation only.

This document captures the service architecture, API contracts, authorization design, i18n keys and test plan needed to implement M1–M5 once a verified local non-production database is available. It is deliberately written so that **no application code assumes the new Prisma models already exist**; all references to `Shipment`, `CourierProfile`, etc. are contracts to be implemented after M1 lands.

---

## 1. Local database availability and resolution

### 1.1 Is local PostgreSQL available?

**No.** Verified by read-only checks:

- No `psql`, `pg_ctl`, `pg_isready` or `postgres` binary on `PATH` or under `C:\Program Files\PostgreSQL`.
- No PostgreSQL Windows service registered.
- No process listening on port 5432 (`netstat`).
- No Docker CLI available.
- WSL is installed but no distribution is installed (`wsl --list` shows none), so no WSL-based Postgres either.

### 1.2 How the project resolves database URLs

- `src/lib/config/env.ts` validates `DATABASE_URL` via `getServerEnv()`. It never reads a URL from `prisma/schema.prisma` (the datasource block has no `url`).
- `src/lib/config/database-url.ts`:
  - `resolveDatabaseUrl(env)` — runtime URL. If `DATABASE_URL` is non-loopback it is normalized (Supabase hosts get `sslmode=no-verify` and pooler port rewriting); otherwise Supabase pooler/direct keys are used when deployed.
  - `resolveMigrationDatabaseUrl(env)` — migration URL. In non-deployed mode it uses `DATABASE_URL` directly; when deployed it prefers `SUPABASE_SESSION_POOLER_KEY`, then transaction pooler, then direct connection, then `DATABASE_URL`.
- `prisma7.config.ts` feeds `resolveMigrationDatabaseUrl(process.env)` into Prisma's `datasource.url`. This is why every `prisma migrate`/`diff` command must receive an explicit URL and why `datasource db` has no `url`.

### 1.3 Current target environment

- `DATABASE_URL` host: `aws-0-eu-west-1.pooler.supabase.com` (Supabase session pooler, port 5432).
- `NODE_ENV`: unset (defaults to `development`), but the host **is** the Production Supabase project.
- There is no separate development database. Every migration, SQL statement, and schema change in this
  project runs against Production, so each one requires the owner's explicit approval first.
- Delivery migrations **M1, M2 and M3 were applied to Production on 2026-12-05** under that approval.
  `courier_service_areas` and the 13 M1 tables now exist; later phases (zones, pricing, earnings,
  payouts, disputes, returns) have **no migration files yet** and remain unapplied.

### 1.4 Migration file preflight — run this before every deploy

A migration file that PostgreSQL cannot parse does not fail harmlessly: Prisma records a row with
`finished_at IS NULL AND rolled_back_at IS NULL`, and that single row then blocks **every** future
`migrate deploy` until it is resolved with `migrate resolve`. Recovering it needs separate approval,
so the cost of skipping preflight is a stalled pipeline plus an authorization round-trip.

**This project has been bitten twice by the same defect: a UTF-8 byte-order mark at byte 1.**
Commit `9551dd2` ("Fix migration SQL encoding") removed one from `20261103211643_add_delivery_method`
in November; in December `20261202000000_delivery_m1_core` failed with
`ERROR: 42601 syntax error at or near ""` for exactly the same reason. PostgreSQL's scanner rejects
U+FEFF, and the failure is invisible in any editor that hides encoding.

Check every pending migration before deploying:

```bash
# 1. No BOM, no non-ASCII bytes. Any line printing "BOM" must be fixed before deploy.
for f in prisma/migrations/*/migration.sql; do
  head -c 3 "$f" | od -An -tx1 | tr -d ' \n' | grep -q '^efbbbf$' && echo "BOM  $f"
done
grep -lP '[^\x00-\x7F]' prisma/migrations/*/migration.sql || echo "all files ASCII-clean"

# 2. Prisma's own read of history: exactly the intended migrations must be listed pending,
#    and no migration may be reported as failed.
npx prisma migrate status

# 3. The blocking condition must be zero:
#    select count(*) from _prisma_migrations
#      where finished_at is null and rolled_back_at is null;
```

If a BOM is found, strip **only those three bytes** and re-verify the statement and line counts are
unchanged, so the fix cannot be confused with an SQL edit:

```bash
node -e "const fs=require('fs'),p='prisma/migrations/<dir>/migration.sql',b=fs.readFileSync(p);
if(b[0]===0xEF&&b[1]===0xBB&&b[2]===0xBF)fs.writeFileSync(p,b.subarray(3));"
```

Do not use `--applied` to recover a migration that created nothing. `--applied` records the migration
as done, so later migrations build on objects that do not exist while the history claims otherwise.
Use `--rolled-back`, which returns it to the pending set. Editing `_prisma_migrations` with direct SQL
is not an acceptable substitute for either.

### 1.5 Establishing an isolated development database (still not in place)

An isolated local database would remove the Production risk entirely. It has not been adopted because
the owner directed the project to keep using the existing Production Supabase connection and not to
introduce another database. If that decision changes:

```powershell
# 1. Start a local managed Postgres (first run downloads the binary; requires network).
npm run db:dev
# Prisma prints a connection URL, e.g. postgresql://postgres:postgres@localhost:5432/...

# 2. Copy that URL into .env as DATABASE_URL (keep the remote Supabase value commented out).
#    Do NOT commit .env.

# 3. Verify it is loopback before anything else:
#    node -e "console.log(new URL(process.env.DATABASE_URL).hostname)"
#    must print localhost / 127.0.0.1.

# 4. Only then run preflight:
#    npx prisma migrate status
#    npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

`--from-url` was removed from the Prisma 7 CLI; `--from-config-datasource` is the replacement.

Rules for this environment:
- `DATABASE_URL` must point at a loopback host before any experimental migration.
- Never run `prisma migrate deploy` against the Supabase URL without the owner's explicit approval.
- Keep the remote Supabase `DATABASE_URL` line commented, not deleted, so it can be restored for read-only inspection.
- `prisma dev` state is local and disposable; resetting it loses only local dev data.

**No database-changing command has been run by this preparation step.**

---

## 2. Service architecture (planned, pre-implementation)

Follow the existing patterns: server components by default, `"use client"` only where needed, Zod at the server boundary, `getServerEnv()` for secrets, `src/lib/logging/logger.ts` for logs, `Decimal` for money.

### 2.1 Module layout (to be created under `src/`)

```
src/server/delivery/
  auth-guards.ts          # requireCourier, requireApprovedCourier, requireDeliveryCompany, requireApprovedDeliveryCompany, requireShipmentActor
  shipments/
    service.ts            # createShipmentFromVendorOrder, transitionStatus, recomputeOrderFulfillment
    transitions.ts        # pure transition map (§5.19.2)
    snapshots.ts          # pickup/dropoff copy helpers
  assignments/
    service.ts            # offer, accept (conditional write), decline, expire, reassign
  proofs/
    service.ts            # OTP generate/verify, photo/signature handling
  couriers/
    registration.ts       # user + profile + application
    documents.ts          # upload, review, private access
  companies/
    registration.ts       # company lifecycle, drivers, vehicles
  pricing/
    zones.ts              # DeliveryZone CRUD
    rules.ts              # DeliveryPricingRule CRUD + versioning
    quote.ts              # server-side quote (FLAT/ZONE/DISTANCE only)
  earnings/
    service.ts            # create on DELIVERED, reverse
  payouts/
    service.ts            # manual Admin workflow
  disputes/
    service.ts
  notifications/
    service.ts            # persistent per-user records

src/features/delivery/     # client components, hooks, view models
src/app/(storefront)/...  # buyer tracking
src/app/studio/...        # seller fulfillment (existing studio shell)
src/app/courier/...       # courier + company dashboards
src/app/admin/delivery/...# admin operations
```

### 2.2 Key invariants the services must enforce

- `Shipment.vendorOrderId` is `@unique`; creation derives `orderId`/`vendorId` from the loaded `VendorOrder` and asserts equality in a transaction.
- `recomputeOrderFulfillment(orderId)` reads all sibling shipments; `FAILED`/`RETURNED` never map to `OrderStatus.CANCELLED`; one `DELIVERED` does not complete a multi-shipment order.
- Accept is a conditional `updateMany({ where: { id, status: 'PENDING', isActive: true } })`; zero count means "already taken".
- Earnings are created only inside the `DELIVERED` transaction; `shipmentId` unique is the DB-level guard.
- `companyId` is never read from a request body; derived from the driver's active `DeliveryCompanyDriver` link or an Admin-approved company.

---

## 3. API contracts (routes to implement, pre-implementation)

All under `/api/...`, all server-authorized, all Zod-validated. Route paths are proposals to be aligned with existing project conventions.

### Buyer
- `GET /api/shipments/[id]` — own shipment only (by `order.customerId`).
- `GET /api/shipments/[id]/proof` — own shipment proof only.
- `GET /api/shipments/[id]/history` — own shipment timeline.

### Seller (studio)
- `GET /api/seller/shipments` — `where: vendorId = actor.vendorId`.
- `POST /api/seller/shipments/[id]/ready-for-pickup` — `PENDING → READY_FOR_PICKUP`.
- `POST /api/seller/shipments/[id]/picked-up` (seller delivery) — `PICKED_UP`.
- `POST /api/seller/shipments/[id]/delivered` (store pickup) — `DELIVERED` with proof.

### Courier
- `POST /api/courier/register` — creates `User(COURIER, PENDING)` + `CourierProfile` + `CourierApplication`.
- `GET /api/courier/application` — own application + status.
- `POST /api/courier/application/submit` / `resubmit`.
- `POST /api/courier/documents` — upload (private namespace).
- `GET /api/courier/documents/[id]` — private authorized route.
- `PATCH /api/courier/availability` — ONLINE/OFFLINE/ON_DELIVERY with consent.
- `GET /api/courier/deliveries` — `where: assignments.some.courierId = actor`.
- `POST /api/courier/assignments/[id]/accept` / `decline`.
- `POST /api/courier/shipments/[id]/status` — validated transition.
- `POST /api/courier/shipments/[id]/proof` — OTP/photo/signature.
- `GET /api/courier/earnings`, `GET /api/courier/payouts`.

### Delivery company
- `POST /api/delivery-companies/register`.
- `GET/PATCH /api/delivery-companies/profile`.
- `GET/POST /api/delivery-companies/drivers` (invite, suspend, remove).
- `GET/POST /api/delivery-companies/vehicles`.
- `GET /api/delivery-companies/deliveries` — `where: assignments.some.companyId = actor.companyId`.

### Admin
- `GET /api/admin/courier-applications`, `POST .../review` (approve/reject/resubmission/suspend).
- `GET /api/admin/delivery-companies`, `POST .../review`.
- `GET /api/admin/shipments`, `POST /api/admin/shipments/[id]/assign`, `.../reassign`.
- `GET /api/admin/delivery-zones`, `POST/PATCH/DELETE`.
- `GET /api/admin/delivery-pricing-rules`, `POST/PATCH`.
- `GET /api/admin/courier-earnings`, `GET /api/admin/courier-payouts`, `POST .../approve|pay|fail|reconcile`.
- `GET /api/admin/delivery-disputes`, `POST .../resolve`.
- `GET /api/admin/delivery-documents/[id]` — private, audited.

### Public/private document route
- `GET /api/delivery/documents/[documentId]` — the only way to read a delivery document; 404 (not 403) on denial; `AuditLog` on Admin access.

---

## 4. Authorization design

New guards (parallel to `requireApprovedVendor`, never overloading it):

- `requireCourier()` — `role === COURIER`, `user.status === ACTIVE`, `courierProfile` exists.
- `requireApprovedCourier()` — above + `courierProfile.status === APPROVED`.
- `requireDeliveryCompany()` — `role === DELIVERY_COMPANY`, `user.status === ACTIVE`, company exists.
- `requireApprovedDeliveryCompany()` — above + `company.status === APPROVED`.
- `requireShipmentActor(shipmentId)` — Admin, or owning seller, or owning buyer, or courier with active accepted assignment, or active driver of the assigned company.

Rules:
- `companyId` and `courierId` are never taken from request bodies.
- Every mutation re-reads eligibility from the DB (status, availability, driver link, company approval).
- Suspended couriers/companies are blocked immediately; `PENDING` offers are cancelled; `ACCEPTED` assignments require explicit Admin reassign/cancel with audit.
- Hard deletion is blocked for users with delivery/financial history; deactivation replaces deletion.

Role exhaustiveness: `Record<UserRole, …>` maps must be updated for `COURIER` and `DELIVERY_COMPANY` (this is desirable — it surfaces every branch needing a decision). Sign-in destination: add `COURIER → /courier/dashboard`, `DELIVERY_COMPANY → /courier/company`.

---

## 5. i18n keys to add (all five locales: en, sw, ar, zh, fr)

Add to `src/i18n/messages/*` (parity test `tests/unit/i18n.test.ts` will fail otherwise). Representative keys:

- `delivery.*` — status labels, method labels, provider labels, failure reasons.
- `courier.*` — registration, application status, availability, earnings, payouts.
- `deliveryCompany.*` — registration, drivers, vehicles, approvals.
- `admin.delivery.*` — review queue, assignment, disputes, pricing, zones.
- `notifications.delivery*` — event titles/bodies (stored as keys, rendered client-side).

No hardcoded English in UI.

---

## 6. Test plan (pre-implementation)

### Unit
- Transition map: every allowed/forbidden transition (§5.19.2) including recoverable `FAILED`.
- Retry: same shipment reused, `attemptNumber` increments, old proof cannot satisfy new attempt.
- Parent-order isolation: one delivered shipment does not complete a multi-shipment order; one failed does not cancel siblings.
- Pricing quote: FLAT/ZONE/DISTANCE, server-side only, currency from shipment.
- Earning amount: `netAmount = gross − commission + adjustment`, Decimal only.
- Payout: amount must equal Σ net; `PAID` requires evidence; duplicate attach rejected.

### Integration (against `TEST_DATABASE_URL`)
- M1: 13 tables created; M2 CHECKs reject invalid rows; partial unique indexes enforce one active assignment.
- Shipment creation: one per `VendorOrder`; multi-seller order → N independent shipments.
- Assignment concurrency: two couriers accepting the same offer → exactly one succeeds.
- Company: driver with suspended link cannot accept; pending company cannot be selected.
- Financial: no duplicate earning per shipment; reversed earning excluded from payout.

### E2E (Playwright)
- Buyer multi-seller checkout → tracking each shipment.
- Seller ready-for-pickup → courier accept → deliver with OTP.
- Failed delivery → retry → delivered.
- Admin assign/reassign, pricing/zone CRUD, payout approve/pay.
- Private document access: owner/Admin only, 404 otherwise.

### Regression
- Existing order/payment/vendor-payout tests must remain green.
- `npm run typecheck`, `lint`, `format:check`, `build` must pass.

---

## 7. What this preparation does NOT do

- No change to `prisma/schema.prisma`.
- No migration files created or run.
- No SQL executed.
- No application code created that references unimplemented models.
- No commit, push or deployment.

The next executable step is M1, and it requires a verified local non-production database (see §1.4). Until then, implementation is blocked at the database layer, and all work above is design/preparation only.