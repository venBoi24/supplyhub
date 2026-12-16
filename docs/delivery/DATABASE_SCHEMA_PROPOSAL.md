# SupplyHub Delivery Management System — Database Schema Proposal

**Document status:** Proposal for review only. **Nothing in this document has been implemented.**
**Prepared:** 2026-11-29 · **Revised:** 2026-11-30 (revision 3, verification pass — see §13)
**Target:** `prisma/schema.prisma` (Prisma 7.10.1, PostgreSQL / Supabase)

**Approved constraints this proposal is built on**

> **Amended 2026-12-16.** Constraint 1's `DELIVERY_COMPANY` role — and the `DeliveryCompany` /
> `DeliveryCompanyDriver` models, their `company_id` columns, and the company-only audit actions — are
> **withdrawn from the product**. The application no longer reads or writes them. Migration
> `20261216000000_remove_delivery_company` removed those tables, columns, enum members and the company
> review-guard function from the local and Production databases on 2026-12-16; nothing in the proposal
> below that describes them is current. Independent and seller-managed drivers are the two delivery
> actors this schema serves.

1. `COURIER` and `DELIVERY_COMPANY` are added to the existing `UserRole` enum. The existing `User` + NextAuth architecture is reused; no second authentication system.
2. Exactly **one `Shipment` per `VendorOrder`**, and each shipment progresses independently of its siblings under the same parent `Order`.
3. Courier payouts use a **manual, Admin-controlled workflow**. No mobile-money, bank, or payment-gateway integration.

**Read-only confirmation for this task**

- `prisma/schema.prisma` not edited.
- No migration files created; no Prisma migration commands run.
- No SQL executed against any database.
- No source code modified; no dependencies installed; auth/authorization untouched.
- No files deleted, renamed, or overwritten. Revision 1 created this file at `docs/delivery/DATABASE_SCHEMA_PROPOSAL.md` (verified absent beforehand); revision 2 edited **only** this file.
- No commit, push, or deploy.

---

## 1. Executive summary

The existing schema already contains the hardest part of a multi-vendor delivery system: `Order` → `VendorOrder` → `OrderItem`, with immutable per-vendor fulfillment groups, server-authoritative money, a verified payment lifecycle, an auditable commission ledger, and a manual vendor payout workflow. The delivery system should be built **on top of** that spine, not beside it.

This proposal therefore:

- **Reuses** `User` (with two new roles), `Vendor` (as the seller/pickup source), `Order` (as the buyer order), `VendorOrder` (as the fulfillment group and the shipment's unique anchor), `OrderItem` (as the shipment's contents), `AuditLog`, `AccountToken`, and the existing `StorageAdapter`.
- **Extends** `DeliveryMethod` additively (no value removed or renamed), and adds delivery actions to `AuditAction`.
- **Designs 18 models, but authorises only 13 of them for the first migration.** `DeliveryZone`, `DeliveryPricingRule`, `CourierEarning`, `CourierPayout`, and `DeliveryDispute` are Class B: designed here in full, but **created in a separate later migration (M5)** with its own approval. The initial migration creates **13 tables**, not 18. §10.3 is the authoritative per-migration model list.
- **Deliberately does not reuse** `Payout` for couriers: `Payout.vendorId` is a required FK to `Vendor`, and courier money must never be able to appear in a seller payout. A separate `CourierPayout` keeps both ledgers semantically clean.
- **Deliberately does not touch** `OrderStatus`. Shipment state lives in `ShipmentStatus`; parent `Order.status` continues to be *derived* using the existing aggregation rule, so payment, refund, and admin order workflows keep working unchanged.

Four integrity points deserve emphasis because they are the ones most likely to be got wrong:

1. **Snapshots, not references.** A shipment stores its own pickup and drop-off address copies. It never joins to `Vendor` or `BuyerAddress` to render an address, so a seller editing their address or a buyer editing their address book cannot rewrite history.
2. **One active assignment.** "One active courier per shipment" is enforced by a **partial unique index** (`WHERE is_active`), not by application code alone. Prisma cannot express partial indexes, so this is raw SQL inside the migration.
3. **Earnings are earned by delivered shipments only.** `CourierEarning.shipmentId` is `UNIQUE`, so a shipment can never produce two earning rows, and the amount is computed server-side from the shipment record — never from a client payload.
4. **One owner per relationship.** A shipment does not store a company FK *and* an assignment company FK. The external company is attached to the shipment through the **assignment** only (README §10.1 makes assignment the act that links a company), so there is exactly one source of truth and no redundant ownership column. See §5.10 and §6.2.

---

## 2. Verification performed against the live schema

Every relation and field below was checked against the current `prisma/schema.prisma` (628 lines) rather than assumed from the Phase 0 audit. Findings that change or sharpen the audit:

| # | Verified fact | Consequence for this proposal |
|---|---|---|
| 1 | `datasource db` declares only `provider = "postgresql"` — **no `url`** (Prisma 7 driver adapter, `@prisma/adapter-pg`). | Migration and `migrate diff` commands must pass connection strings explicitly; there is no datasource URL to read from the schema. |
| 2 | `User` has **no** address, courier, or notification relations. | `BuyerAddress`, `CourierProfile`, `DeliveryCompany`, `Notification` all add new back-relations to `User`. |
| 3 | `UserRole` = `CUSTOMER`, `VENDOR`, `ADMIN` only. | Two enum values added; every `role ===` branch and `getPostSignInDestination` must be re-audited at implementation time. |
| 4 | NextAuth `jwt` callback selects `role`, `status`, `sessionVersion`, and `vendor{ id, status, verificationStatus }` only. | Courier session claims need the same treatment (`courierId`, `courierStatus`, `companyId`, `companyStatus`), added without changing the existing vendor claims. |
| 5 | `Vendor` already has `latitude`/`longitude` `Decimal(10,7)`, `address`, `city`, `street`, `contactPhone`, `status`, `verificationStatus`, plus review and appeal fields. | Seller pickup data exists; shipments copy it as a snapshot instead of joining. |
| 6 | `Order` already has `deliveryMethod DeliveryMethod @default(PICKUP)`, `deliveryDistanceKm Decimal(10,3)`, `customerLatitude/Longitude Decimal(10,7)`, and full inline address fields (`recipientName`, `contactEmail`, `contactPhone`, `addressLine1/2`, `city`, `region`, `postalCode`, `countryCode`). | `BuyerAddress` is a *convenience* layer; `Order` snapshots stay authoritative and unchanged. |
| 7 | `VendorOrder` has `@@unique([orderId, vendorId])`, `status OrderStatus`, `subtotal`, and relations to `items` and `commissionEntries`. **No shipment relation.** | A `Shipment` keyed by a unique `vendorOrderId` is exactly the one-shipment-per-fulfillment-group rule. |
| 8 | `OrderItem` stores `productName`, `productSlug`, `sku`, `imageKey`, `unitPrice`, `lineTotal`, `currency`, and `vendorOrderId`. | `ShipmentItem` can be a thin join (`shipmentId`, `orderItemId`, `quantity`); no item data is duplicated. |
| 9 | `OrderStatus` = `AWAITING_PAYMENT`, `PAID`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `EXPIRED`. | Shipment detail is added as a **separate** enum; `OrderStatus` is not extended, avoiding payment/refund regressions. |
| 10 | `DeliveryMethod` = `PICKUP`, `DELIVERY` only, and `Order.deliveryMethod` defaults to `PICKUP`. | New values are **appended**; legacy values are retained and mapped. |
| 11 | `Payout` requires `vendorId` (FK to `Vendor`, `onDelete: Restrict`) and has `PENDING/APPROVED/PROCESSING/PAID/RECONCILED/FAILED` plus `reference @unique`, `periodStart/End`, `approvedAt/paidAt/reconciledAt`. **No `paymentMethod`, no requester.** | `CourierPayout` mirrors this shape but belongs to a courier, and adds `requestedAt`/`paymentMethod`/`approvedById`. |
| 12 | `AuditLog` uses `action AuditAction`, `targetType String`, `targetId String?`, `metadata Json?`, with indexes on `(targetType, targetId)` and `createdAt`. | Delivery auditing needs **no schema change** beyond new `AuditAction` values. |
| 13 | `AuditAction` currently has 31 values; none relate to delivery. | Additions listed in §4. |
| 14 | `STORAGE_KEY_PATTERN` is products-only: `^products/<uuid>/<uuid>\.(jpg\|png\|webp\|gif\|avif\|bmp)$`. | Delivery documents and proof photos need **new key namespaces** and a **private** access path; they must never match the public `/media` pattern. |
| 15 | Vendor verification uploads (`vendors/{id}/verification/...`) are stored but are outside `isStorageKey`, so they are currently unservable. | Same class of bug must not be repeated for `courier-documents/`. The proposal includes a private document route. |
| 16 | `Product.dimensions` is a free-text `String`; there is no numeric weight/dimension field. | Weight-based pricing cannot be implemented from current product data; see open questions. |
| 17 | No `Notification`, `Shipment`, `Courier*`, `DeliveryZone`, or dispute model exists anywhere in the schema. | Confirmed net-new; no duplicate-model risk. |
| 18 | `User` deletion already exists in admin flows (`USER_DELETED` audit action). | New courier/company FKs use `onDelete: Restrict` so a user with delivery history cannot be hard-deleted; deactivation replaces deletion. |

---

## 3. Final proposed model list and classification

**Classification key**

- **A — Required for initial delivery functionality:** needed for Phases 1–3 (checkout/shipments, seller fulfillment, courier & company registration). **Created in M1.**
- **B — Required for a later phase:** designed now, **not created in M1**; created in M5 with its own approval.
- **C — Optional / future enhancement:** not recommended for the initial build and not scheduled.

**Migration column** is authoritative: it states the migration that actually creates the table. §10.3 restates the same list and must always agree with this table.

| # | Model | Table | Class | Migration | One-line purpose |
|---|---|---|---|---|---|
| 1 | `BuyerAddress` | `buyer_addresses` | **A** | M1 | Buyer address book reused at checkout; orders keep their own snapshot. |
| 2 | `CourierProfile` | `courier_profiles` | **A** | M1 | 1:1 with a `COURIER` user; identity, operating area, availability, status. |
| 3 | `CourierApplication` | `courier_applications` | **A** | M1 | Review cycle per submission, so resubmissions and rejections are historically auditable. |
| 4 | `CourierDocument` | `courier_documents` | **A** | M1 | Private identity/business/vehicle documents with review status (courier **or** company owner). |
| 5 | `DeliveryCompany` | `delivery_companies` | **A** | M1 | 1:1 with a `DELIVERY_COMPANY` user; company profile, review lifecycle, operating areas. |
| 6 | `DeliveryCompanyDriver` | `delivery_company_drivers` | **A** | M1 | Authorizes a `CourierProfile` to act for a `DeliveryCompany`. |
| 7 | `DeliveryVehicle` | `delivery_vehicles` | **A** | M1 | Vehicle owned by a courier **or** a company; plate, type, document keys. |
| 8 | `Shipment` | `shipments` | **A** | M1 | One per `VendorOrder`; address snapshots, provider, fee, status, timestamps. |
| 9 | `ShipmentItem` | `shipment_items` | **A** | M1 | Join to `OrderItem` with quantity; survives future shipment splitting. |
| 10 | `ShipmentAssignment` | `shipment_assignments` | **A** | M1 | Courier **or** company offer + acceptance history, one active at a time. |
| 11 | `ShipmentStatusHistory` | `shipment_status_history` | **A** | M1 | Append-only timeline with actor, attempt number, failure reason, optional location. |
| 12 | `DeliveryProof` | `delivery_proofs` | **A** | M1 | OTP hash / photo / signature / recipient confirmation per attempt. |
| 13 | `Notification` | `notifications` | **A** | M1 | Persistent per-user event records for all five roles. |
| 14 | `DeliveryZone` | `delivery_zones` | **B** | M5 | Region/district/ward fee bands. |
| 15 | `DeliveryPricingRule` | `delivery_pricing_rules` | **B** | M5 | Versioned pricing policy (flat/zone/distance/weight/seller/free). |
| 16 | `CourierEarning` | `courier_earnings` | **B** | M5 | One row per delivered shipment; gross/commission/adjustment/net. |
| 17 | `CourierPayout` | `courier_payouts` | **B** | M5 | Manual Admin payout batches, separate from vendor `Payout`. |
| 18 | `DeliveryDispute` | `delivery_disputes` | **B** | M5 | Failure/dispute review with responsible party and resolution. |

**Totals:** 18 models designed · **13 created in M1** · **0 created in M2** (M2 adds raw-SQL constraints only) · 0 in M3/M4 (data only) · **5 created in M5** · 0 Class C models scheduled.

**Why the split is where it is.** M1 must contain everything the first shippable delivery capability needs: a shipment, its contents, its timeline, its proof, its courier/company identities and documents, buyer addresses, and notifications. The five Class B models are not referenced by any M1 table — that is the test for the boundary:

- `DeliveryZone` and `DeliveryPricingRule` are only needed once the fee engine replaces today's working distance calculation, and `Shipment` records the applied rule by **key string**, not by FK (§5.8), so no dependency is created.
- `CourierEarning`, `CourierPayout`, and `DeliveryDispute` depend on `Shipment` and `CourierProfile` (both M1), so they can safely arrive later without altering M1 tables.
- The only cross-boundary references are **inverse** relation fields on M1 models (for example `CourierProfile.earnings`). Prisma requires both sides to exist, so those inverse fields are **absent from the M1 schema snapshot** and added in M5. §10.3 lists them explicitly.

**Models considered and rejected or merged**

| Considered | Verdict | Reason |
|---|---|---|
| Separate `DeliveryCompanyApplication` | **Rejected — company review lives on `DeliveryCompany`** | Companies submit one lifecycle, exactly like `Vendor` (which stores `status`, `reviewNote`, `reviewedAt`, `reviewedById` on the same row). A second table would duplicate the `Vendor` pattern for no gain. Courier applications stay separate because couriers legitimately resubmit documents repeatedly. See §5.5 and decision **D-APP** in the final section. |
| `CourierApplication.accountType` / `CourierAccountType` | **Removed** | With company review handled by `DeliveryCompany`, a `COMPANY` application value would have no row to point at. It was an unused, misleading enum value. Removed rather than kept "for later". |
| `CourierProfile.companyId` | **Rejected** | A courier may move between companies; a scalar FK would destroy that history and create two sources of truth for authorization. `DeliveryCompanyDriver` is the single source. |
| `Shipment.companyId` | **Rejected** | It would duplicate `ShipmentAssignment.companyId` and allow the two to disagree. The company is attached through the assignment (§5.10, §6.2). |
| Separate `DeliveryCompanyDocument` | **Merged into `CourierDocument`** | One document table with exactly one owner (`courierApplicationId` XOR `companyId`, enforced by CHECK) avoids two near-identical models. |
| `Shipment` per `OrderItem` or per package | **Rejected** | Approved decision is exactly one shipment per `VendorOrder`. `ShipmentItem` keeps the door open without a schema change. |
| Separate `DeliveryAttempt` model | **Rejected** | `Shipment.vendorOrderId` is unique, so a retry cannot create a second shipment. Attempts are recorded on `ShipmentStatusHistory` (`attemptNumber`, `failureReason`) and on `DeliveryProof.attempt`, which already models per-attempt proof. See §5.19. |
| `Shipment.zoneId` FK | **Rejected** | It would force `DeliveryZone` (Class B) into M1 and break the migration boundary. Replaced by `pricingRuleKey` (a string snapshot), which is also better for historical fee auditability. |
| Reuse `Payout` for couriers | **Rejected** | `Payout.vendorId` is required and `onDelete: Restrict`; a courier payout would need a nullable second owner, which weakens both ledgers. |
| `CourierEarning` as a `CommissionLedger` entry type | **Rejected** | `CommissionLedger` is keyed to `orderId` and seller money (`VENDOR_EARNING`, `PLATFORM_COMMISSION`, `PROVIDER_FEE`). Courier pay is a different ledger with its own payout lifecycle. Reusing it would corrupt seller reporting. |
| `DeliveryProof` folded into `ShipmentStatusHistory` | **Rejected** | Proof has binary media, OTP hashes, and per-attempt semantics; history is an immutable status timeline. |
| `CourierLocationPing` | **Deferred (Class C)** | Initial phase stores `CourierProfile.lastLatitude/lastLongitude/lastLocationAt` plus coordinates on status events. A high-frequency ping table is only needed if live continuous tracking is approved later. |
| `NotificationPreference` | **Deferred (Class C)** | Defaults per notification type are sufficient initially. |
| `DeliveryZone` folded into `DeliveryPricingRule` | **Rejected** | Zones are referenced by rules and by courier operating areas; keeping them separate avoids duplicated geography strings. |

---

## 4. Enum design (Deliverable 2)

### 4.1 Existing enums — additive only

```prisma
enum UserRole {
  CUSTOMER
  VENDOR
  ADMIN
  COURIER           // NEW
  DELIVERY_COMPANY  // NEW
}

enum DeliveryMethod {
  PICKUP            // LEGACY — retained, see compatibility note
  DELIVERY          // LEGACY — retained, see compatibility note
  STANDARD          // NEW — SupplyHub courier network
  SELLER_DELIVERY   // NEW — seller delivers with own staff/vehicle
  STORE_PICKUP      // NEW — buyer collects at the seller's location
}

enum AuditAction {
  // ... existing 31 values unchanged ...
  COURIER_APPLICATION_SUBMITTED
  COURIER_APPLICATION_REVIEW_STARTED
  COURIER_APPROVED
  COURIER_REJECTED
  COURIER_RESUBMISSION_REQUESTED
  COURIER_SUSPENDED
  COURIER_DEACTIVATED
  COURIER_DOCUMENT_UPLOADED
  COURIER_DOCUMENT_REVIEWED
  DELIVERY_COMPANY_SUBMITTED
  DELIVERY_COMPANY_APPROVED
  DELIVERY_COMPANY_REJECTED
  DELIVERY_COMPANY_SUSPENDED
  DELIVERY_COMPANY_DRIVER_LINKED
  DELIVERY_COMPANY_DRIVER_REMOVED
  SHIPMENT_CREATED
  SHIPMENT_READY_FOR_PICKUP
  SHIPMENT_ASSIGNED
  SHIPMENT_REASSIGNED
  SHIPMENT_ASSIGNMENT_ACCEPTED
  SHIPMENT_ASSIGNMENT_DECLINED
  SHIPMENT_STATUS_UPDATED
  SHIPMENT_ATTEMPT_FAILED
  SHIPMENT_RETRY_SCHEDULED
  SHIPMENT_DELIVERED
  SHIPMENT_FAILED
  SHIPMENT_RETURNED
  SHIPMENT_CANCELLED
  DELIVERY_PROOF_RECORDED
  DELIVERY_PRICING_UPDATED
  DELIVERY_ZONE_UPDATED
  COURIER_EARNING_CREATED
  COURIER_EARNING_REVERSED
  COURIER_PAYOUT_REQUESTED
  COURIER_PAYOUT_APPROVED
  COURIER_PAYOUT_PAID
  COURIER_PAYOUT_FAILED
  COURIER_PAYOUT_RECONCILED
  DELIVERY_DISPUTE_OPENED
  DELIVERY_DISPUTE_RESOLVED
}
```

**Compatibility note on `DeliveryMethod`.** No value is removed or renamed.

- Historical rows keep `PICKUP` / `DELIVERY` exactly as stored. They remain readable and renderable.
- Semantically, `PICKUP` ≡ `STORE_PICKUP` and `DELIVERY` ≡ `STANDARD`. This mapping lives in one pure function (`legacyDeliveryMethod()`), not scattered through the codebase.
- New orders write only the three new values. A **backfill is deliberately not part of the first migration** — it is a separate, approved, reversible-by-snapshot step (see §10.4).
- `Order.deliveryMethod` keeps `@default(PICKUP)` until the checkout write path is switched; changing the default is a later migration so that any code path not yet updated keeps its current behaviour.

### 4.2 New enums

```prisma
/// Operating state of a courier profile or a delivery company account.
/// Mirrors the intent of the existing VendorStatus, with DEACTIVATED added.
enum CourierAccountStatus {
  PENDING
  APPROVED
  REJECTED
  SUSPENDED
  DEACTIVATED
}

/// Review lifecycle of one courier application submission.
enum CourierApplicationStatus {
  DRAFT
  PENDING_REVIEW
  UNDER_REVIEW
  APPROVED
  REJECTED
  RESUBMISSION_REQUIRED
  SUSPENDED
  DEACTIVATED
}

/// Self-declared working availability. Never a substitute for account status.
enum CourierAvailability {
  OFFLINE
  ONLINE
  ON_DELIVERY
}

enum VehicleType {
  BICYCLE
  MOTORCYCLE
  CAR
  VAN
  TRUCK
  OTHER
}

/// Who is expected to perform the delivery for this shipment.
enum DeliveryProviderType {
  SUPPLYHUB_COURIER
  SELLER
  EXTERNAL_COMPANY
}

enum DeliveryDocumentType {
  PROFILE_PHOTO
  NATIONAL_ID
  NIDA_CARD
  DRIVING_LICENCE
  PASSPORT
  VEHICLE_PHOTO
  VEHICLE_REGISTRATION
  BUSINESS_REGISTRATION_CERT
  BUSINESS_LICENCE
  TAX_CERTIFICATE
  REPRESENTATIVE_ID
  OTHER
}

enum DeliveryDocumentStatus {
  PENDING
  APPROVED
  REJECTED
  RESUBMISSION_REQUIRED
  EXPIRED
}

enum ShipmentStatus {
  PENDING              // created; seller has not finished preparing
  READY_FOR_PICKUP     // seller packed and released the parcel
  ASSIGNED             // offered to a courier or company; not yet accepted
  ACCEPTED             // courier/driver accepted the offer
  ARRIVED_AT_PICKUP    // courier at the seller
  PICKED_UP            // courier has the parcel
  IN_TRANSIT           // moving to the buyer
  OUT_FOR_DELIVERY     // final leg
  DELIVERED            // terminal success
  FAILED               // this attempt failed; RECOVERABLE (see §5.19)
  RETURNED             // parcel back with the seller; terminal for this shipment
  CANCELLED            // no delivery will occur; terminal
}

enum ShipmentAssignmentStatus {
  PENDING
  ACCEPTED
  DECLINED
  EXPIRED
  CANCELLED
  COMPLETED
}

enum DeliveryProofType {
  OTP
  PHOTO
  RECIPIENT_CONFIRMATION
  SIGNATURE
}

enum DeliveryFailureReason {
  BUYER_UNAVAILABLE
  INCORRECT_ADDRESS
  BUYER_REFUSED
  UNREACHABLE_DESTINATION
  PACKAGE_DAMAGED
  PACKAGE_LOST
  SELLER_NOT_READY
  COURIER_CANCELLED
  EXTERNAL_PROVIDER_FAILURE
  OTHER
}

enum DeliveryPricingType {
  FLAT
  ZONE
  DISTANCE
  WEIGHT
  SELLER_SPECIFIC
  FREE
}

enum CourierEarningStatus {
  PENDING     // shipment not yet terminal-successful
  AVAILABLE   // delivered, eligible for payout
  PAID        // included in a paid CourierPayout
  REVERSED    // cancelled/corrected, kept for audit
}

enum CourierPayoutStatus {
  PENDING
  APPROVED
  PROCESSING
  PAID
  FAILED
  REJECTED
  CANCELLED
  RECONCILED
}

enum DeliveryDisputeStatus {
  OPEN
  UNDER_REVIEW
  AWAITING_EVIDENCE
  RESOLVED
  REJECTED
  CLOSED
}

enum DeliveryDisputeParty {
  BUYER
  SELLER
  COURIER
  DELIVERY_COMPANY
  PLATFORM
}

/// Status of a courier's membership in a company's driver roster.
enum CompanyDriverStatus {
  INVITED
  ACTIVE
  SUSPENDED
  REMOVED
}
```

**Removed from an earlier draft: `CourierAccountType`.** It carried `INDIVIDUAL` / `COMPANY` on `CourierApplication`, but `DeliveryCompany` owns the company review lifecycle, so a `COMPANY` application had no target row and no code path. The enum and the `accountType` field are gone; the account type is expressed by which table the record lives in (`CourierProfile` vs `DeliveryCompany`). See §5.3 and decision **D-APP** in the final section.

**Why a separate `ShipmentStatus` instead of extending `OrderStatus`.** `OrderStatus` is consumed by payment (`AWAITING_PAYMENT` expiry), refunds, admin order lists, and seller fulfillment transitions. Adding twelve delivery values there would force every existing `Record<OrderStatus, …>` map (`ORDER_STATUS_LABELS`, `ORDER_STATUS_LABEL_KEYS`, `NEXT_VENDOR_ORDER_STATUS`) to change, and would let an invalid delivery state leak into payment logic. Shipment detail belongs in its own enum; `OrderStatus` stays the coarse, payment-compatible view.

**Delivery method × provider type.** These two fields together express the four README delivery models. They are not interchangeable, and a raw-SQL `CHECK` keeps them consistent:

| `deliveryMethod` | `providerType` | Courier/company assignment | Who moves the parcel |
|---|---|---|---|
| `STANDARD` | `SUPPLYHUB_COURIER` | **Required** | Approved SupplyHub courier (individual or via company) |
| `STANDARD` | `EXTERNAL_COMPANY` | **Required** (company or driver) | Approved third-party delivery company |
| `SELLER_DELIVERY` | `SELLER` | Forbidden | The seller's own staff/vehicle |
| `STORE_PICKUP` | `SELLER` | Forbidden | Nobody — the buyer collects |
| `PICKUP` (legacy) | `SELLER` | Forbidden | Buyer collects (historical rows) |
| `DELIVERY` (legacy) | `SUPPLYHUB_COURIER` | Required for new work; historical rows may have none | Courier |

**[raw SQL]** `CHECK (delivery_method NOT IN ('SELLER_DELIVERY','STORE_PICKUP','PICKUP') OR provider_type = 'SELLER')` — prevents a "seller delivery" that secretly requires a courier, or a "store pickup" with a courier assignment.

**Why `CourierAvailability` is separate from `CourierAccountStatus`.** "Offline" must never be confused with "suspended". A suspended courier could otherwise set themselves online. Authorization reads **both**: account status must be `APPROVED` and user status `ACTIVE`; availability only affects dispatch eligibility.

---

## 5. Proposed model definitions (Deliverable 1)

Conventions deliberately copied from the existing schema so the new tables look native:

- `String @id @default(uuid()) @db.Uuid` primary keys.
- `@map("snake_case")` on every multi-word column and `@@map("snake_case_plural")` on every table.
- `@db.Timestamptz(6)` for instants, `@db.Date` for dates of birth, `Decimal(10,7)` for coordinates, `Decimal(12,2)` for money, `@db.VarChar(3)` for currency.
- `createdAt DateTime @default(now())` + `updatedAt DateTime @updatedAt` on mutable records; **`createdAt` only** on append-only records (`ShipmentStatusHistory`, `ShipmentItem`, `Notification`).
- Money is always `Decimal`, never `Float`. No computed totals are stored from client input.
- `onDelete: Restrict` on every relation that carries financial, delivery, or identity history. Soft state (`SUSPENDED`, `DEACTIVATED`, `CANCELLED`) replaces deletion.

> These are proposal definitions, not applied migrations. A few constraints (marked **[raw SQL]**) cannot be expressed in Prisma's schema language and must be added with `ALTER TABLE` inside the generated migration.

### 5.1 `BuyerAddress` — buyer address book (Class A)

```prisma
model BuyerAddress {
  id            String    @id @default(uuid()) @db.Uuid
  userId        String    @map("user_id") @db.Uuid
  user          User      @relation("BuyerAddresses", fields: [userId], references: [id], onDelete: Cascade)
  label         String    @default("Home") @db.VarChar(40)
  recipientName String    @map("recipient_name") @db.VarChar(120)
  contactPhone  String    @map("contact_phone") @db.VarChar(20)
  addressLine1  String    @map("address_line1") @db.VarChar(200)
  addressLine2  String?   @map("address_line2") @db.VarChar(200)
  city          String    @db.VarChar(80)
  region        String    @db.VarChar(80)
  district      String?   @db.VarChar(80)
  ward          String?   @db.VarChar(80)
  postalCode    String?   @map("postal_code") @db.VarChar(20)
  countryCode   String    @map("country_code") @db.VarChar(2)
  latitude      Decimal?  @db.Decimal(10, 7)
  longitude     Decimal?  @db.Decimal(10, 7)
  isDefault     Boolean   @default(false) @map("is_default")
  deletedAt     DateTime? @map("deleted_at") @db.Timestamptz(6)
  createdAt     DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt     DateTime  @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@index([userId, deletedAt])
  @@index([userId, isDefault])
  @@map("buyer_addresses")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` (uuid) |
| Foreign keys | `userId → users.id`, `onDelete: Cascade` (an address has no financial value) |
| Unique constraints | **[raw SQL]** `CREATE UNIQUE INDEX buyer_addresses_one_default_per_user ON buyer_addresses (user_id) WHERE is_default AND deleted_at IS NULL;` — Prisma cannot express partial unique indexes |
| Indexes | `(user_id, deleted_at)` for list queries; `(user_id, is_default)` |
| Nullable | `addressLine2`, `district`, `ward`, `postalCode`, `latitude`, `longitude`, `deletedAt` |
| Required | `recipientName`, `contactPhone`, `addressLine1`, `city`, `region`, `countryCode` — matches the fields `Order` already requires |
| Timestamps | `createdAt`, `updatedAt` |
| Deletion / retention | Soft delete via `deletedAt` so the UI can keep "recently used" semantics. Hard delete is allowed after 30 days via a retention job. **Orders never reference this table**, so deletion can never corrupt order history. |
| Why not reuse `Order` address fields | Those are per-order snapshots and must remain immutable. An address book is editable by definition; mixing the two would corrupt history. |

### 5.2 `CourierProfile` — individual courier account (Class A)

```prisma
model CourierProfile {
  id                 String               @id @default(uuid()) @db.Uuid
  userId             String               @unique @map("user_id") @db.Uuid
  user               User                 @relation("CourierProfile", fields: [userId], references: [id], onDelete: Restrict)
  legalName          String               @map("legal_name") @db.VarChar(160)
  dateOfBirth        DateTime?            @map("date_of_birth") @db.Date
  phone              String               @db.VarChar(20)
  residentialAddress String?              @map("residential_address") @db.VarChar(300)
  region             String               @db.VarChar(80)
  district           String               @db.VarChar(80)
  preferredAreas     String[]             @default([]) @map("preferred_areas")
  experienceNote     String?              @map("experience_note") @db.Text
  status             CourierAccountStatus @default(PENDING)
  availability       CourierAvailability  @default(OFFLINE)
  locationConsentAt  DateTime?            @map("location_consent_at") @db.Timestamptz(6)
  lastLatitude       Decimal?             @map("last_latitude") @db.Decimal(10, 7)
  lastLongitude      Decimal?             @map("last_longitude") @db.Decimal(10, 7)
  lastLocationAt     DateTime?            @map("last_location_at") @db.Timestamptz(6)
  approvedAt         DateTime?            @map("approved_at") @db.Timestamptz(6)
  suspendedAt        DateTime?            @map("suspended_at") @db.Timestamptz(6)
  suspensionReason   String?              @map("suspension_reason") @db.Text
  deactivatedAt      DateTime?            @map("deactivated_at") @db.Timestamptz(6)
  createdAt          DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt          DateTime             @updatedAt @map("updated_at") @db.Timestamptz(6)

  applications CourierApplication[]
  vehicles     DeliveryVehicle[]
  companyLinks DeliveryCompanyDriver[] @relation("CompanyDriverCourier")
  assignments  ShipmentAssignment[]

  // Class B inverse relations — added in M5, absent from the M1 schema snapshot:
  earnings     CourierEarning[]
  payouts      CourierPayout[]

  @@index([status, availability])
  @@index([region, district])
  @@map("courier_profiles")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `userId → users.id`, `@unique`, `onDelete: Restrict` — a courier with delivery history can never be hard-deleted |
| Unique constraints | `userId` unique enforces one courier profile per user |
| Indexes | `(status, availability)` for dispatch eligibility; `(region, district)` for operating-area filtering |
| Nullable | `dateOfBirth`, `residentialAddress`, `experienceNote`, all `*At` lifecycle stamps, `lastLatitude/lastLongitude/lastLocationAt`, `suspensionReason` |
| Required | `legalName`, `phone`, `region`, `district`, `status`, `availability` |
| Timestamps | `createdAt`, `updatedAt` + explicit lifecycle stamps (more useful in reports than parsing `updatedAt`) |
| Deletion / retention | Never hard-deleted. `DEACTIVATED` + `deactivatedAt` is the terminal state. Personal data is redacted by a retention job only after the legal window and only with an audit entry. |
| Location fields | Written **only** when `locationConsentAt IS NOT NULL` and the courier is `ONLINE`/`ON_DELIVERY`. They are last-known values, not a track history. |
| `phone` duplication | `User.phone` exists but is optional and shared with buyers/sellers. `CourierProfile.phone` is the operational contact number shown to sellers on handover. Keep both; the courier profile is authoritative for delivery. |

### 5.3 `CourierApplication` — review cycle per submission (Class A)

```prisma
model CourierApplication {
  id                String                   @id @default(uuid()) @db.Uuid
  courierId         String                   @map("courier_id") @db.Uuid
  courier           CourierProfile           @relation(fields: [courierId], references: [id], onDelete: Restrict)
  status            CourierApplicationStatus @default(DRAFT)
  submittedAt       DateTime?                @map("submitted_at") @db.Timestamptz(6)
  reviewedAt        DateTime?                @map("reviewed_at") @db.Timestamptz(6)
  reviewedById      String?                  @map("reviewed_by_id") @db.Uuid
  reviewedBy        User?                    @relation("CourierApplicationReviewer", fields: [reviewedById], references: [id], onDelete: SetNull)
  reviewNote        String?                  @map("review_note") @db.Text
  rejectionReason   String?                  @map("rejection_reason") @db.Text
  resubmissionCount Int                      @default(0) @map("resubmission_count")
  createdAt         DateTime                 @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt         DateTime                 @updatedAt @map("updated_at") @db.Timestamptz(6)

  documents CourierDocument[]

  @@index([status, createdAt])
  @@index([courierId, createdAt])
  @@index([reviewedById])
  @@map("courier_applications")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `courierId → courier_profiles.id` (`Restrict`); `reviewedById → users.id` (`SetNull`, so deleting an admin does not erase the review trail) |
| Unique constraints | None. Multiple applications per courier **by design** (resubmission after `REJECTED` / `RESUBMISSION_REQUIRED`). |
| Indexes | `(status, createdAt)` = admin queue; `(courierId, createdAt)` = courier history; `(reviewedById)` for reviewer reports |
| Nullable | `submittedAt`, `reviewedAt`, `reviewedById`, `reviewNote`, `rejectionReason` |
| Required | `courierId`, `status`, `resubmissionCount` |
| Timestamps | `createdAt`, `updatedAt` + `submittedAt` / `reviewedAt` |
| Deletion / retention | Never deleted. Documents follow the document retention policy (§9.9). |
| Why separate from `CourierProfile` | The README requires resubmission after rejection, plus a full application history and per-document review. Folding this into the profile row (as `Vendor` does) would lose every prior cycle. |
| Why this table is **individual-courier only** | Company registration is a different lifecycle with different fields (registration number, business documents, fleet, representative) and is owned by `DeliveryCompany`, mirroring how `Vendor` owns its own review fields. A `COMPANY` value here would have no row to point at, so the `accountType` discriminator was removed (see §4.2 and decision **D-APP** in the final section). |
| Self-approval guard | `reviewedById` must differ from `courier.userId`. This is enforced in the service layer **and** by a raw-SQL trigger check in M2, because it is a fraud control. |

### 5.4 `CourierDocument` — private identity/business documents (Class A)

```prisma
model CourierDocument {
  id                  String                @id @default(uuid()) @db.Uuid
  courierApplicationId String?              @map("courier_application_id") @db.Uuid
  courierApplication  CourierApplication?   @relation(fields: [courierApplicationId], references: [id], onDelete: Restrict)
  companyId           String?               @map("company_id") @db.Uuid
  company             DeliveryCompany?      @relation(fields: [companyId], references: [id], onDelete: Restrict)
  type                DeliveryDocumentType
  storageKey          String                @unique @map("storage_key") @db.VarChar(200)
  contentType         String                @map("content_type") @db.VarChar(64)
  byteSize            Int                   @map("byte_size")
  contentHash         String                @map("content_hash") @db.VarChar(64)
  status              DeliveryDocumentStatus @default(PENDING)
  reviewNote          String?               @map("review_note") @db.Text
  reviewedAt          DateTime?             @map("reviewed_at") @db.Timestamptz(6)
  reviewedById        String?               @map("reviewed_by_id") @db.Uuid
  reviewedBy          User?                 @relation("CourierDocumentReviewer", fields: [reviewedById], references: [id], onDelete: SetNull)
  expiresAt           DateTime?             @map("expires_at") @db.Timestamptz(6)
  uploadedAt          DateTime              @default(now()) @map("uploaded_at") @db.Timestamptz(6)
  deletedAt           DateTime?             @map("deleted_at") @db.Timestamptz(6)
  createdAt           DateTime              @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt           DateTime              @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@index([courierApplicationId, type])
  @@index([companyId, type])
  @@index([status, uploadedAt])
  @@map("courier_documents")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `courierApplicationId` **or** `companyId` — exactly one. **[raw SQL]** `CHECK (num_nonnulls(courier_application_id, company_id) = 1)` |
| Unique constraints | `storageKey` unique (one row per stored object); `(courierApplicationId, type)` should **not** be unique — a resubmission keeps both old and new documents and the newest approved one wins |
| Indexes | `(courier_application_id, type)`, `(company_id, type)`, `(status, uploaded_at)` for the review queue |
| Nullable | Owner columns (one is always set), `reviewNote`, `reviewedAt`, `reviewedById`, `expiresAt`, `deletedAt` |
| Required | `type`, `storageKey`, `contentType`, `byteSize`, `contentHash`, `status`, `uploadedAt` |
| Timestamps | `uploadedAt`, `createdAt`, `updatedAt`, `reviewedAt` |
| Deletion / retention | Soft delete (`deletedAt`) + object deletion after the retention window. **Never** public. |
| `contentHash` | SHA-256 of the bytes, computed server-side. Detects duplicate uploads and proves the reviewed file is the stored file. |
| NIDA handling | The NIDA **number** is never stored as free text in this table. If policy requires it, store it encrypted in a dedicated column or as a salted hash plus last four digits — see Q4. |

### 5.5 `DeliveryCompany` — company account (Class A)

```prisma
model DeliveryCompany {
  id                String               @id @default(uuid()) @db.Uuid
  userId            String               @unique @map("user_id") @db.Uuid
  user              User                 @relation("DeliveryCompanyOwner", fields: [userId], references: [id], onDelete: Restrict)
  name              String               @db.VarChar(160)
  slug              String               @unique @db.VarChar(180)
  registrationNumber String              @unique @map("registration_number") @db.VarChar(80)
  description       String?              @db.Text
  phone             String               @db.VarChar(20)
  email             String               @db.VarChar(160)
  addressLine1      String               @map("address_line1") @db.VarChar(200)
  addressLine2      String?              @map("address_line2") @db.VarChar(200)
  city              String               @db.VarChar(80)
  region            String               @db.VarChar(80)
  district          String?              @db.VarChar(80)
  countryCode       String               @map("country_code") @db.VarChar(2)
  operatingRegions  String[]             @default([]) @map("operating_regions")
  operatingDistricts String[]            @default([]) @map("operating_districts")
  status            CourierAccountStatus @default(PENDING)
  submittedAt       DateTime?            @map("submitted_at") @db.Timestamptz(6)
  reviewedAt        DateTime?            @map("reviewed_at") @db.Timestamptz(6)
  reviewedById      String?              @map("reviewed_by_id") @db.Uuid
  reviewedBy        User?                @relation("DeliveryCompanyReviewer", fields: [reviewedById], references: [id], onDelete: SetNull)
  reviewNote        String?              @map("review_note") @db.Text
  rejectionReason   String?              @map("rejection_reason") @db.Text
  resubmissionCount Int                  @default(0) @map("resubmission_count")
  approvedAt        DateTime?            @map("approved_at") @db.Timestamptz(6)
  suspendedAt       DateTime?            @map("suspended_at") @db.Timestamptz(6)
  suspensionReason  String?              @map("suspension_reason") @db.Text
  createdAt         DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt         DateTime             @updatedAt @map("updated_at") @db.Timestamptz(6)

  drivers     DeliveryCompanyDriver[]
  vehicles    DeliveryVehicle[]
  documents   CourierDocument[]
  assignments ShipmentAssignment[]

  // Class B inverse relations — added in M5, absent from the M1 schema snapshot:
  earnings    CourierEarning[]

  @@index([status, createdAt])
  @@index([region, status])
  @@map("delivery_companies")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `userId → users.id`, `@unique`, `Restrict`; `reviewedById → users.id`, `SetNull` |
| Unique constraints | `userId`, `slug`, `registrationNumber` |
| Indexes | `(status, createdAt)` admin queue; `(region, status)` for assignment matching |
| Nullable | `description`, `addressLine2`, `district`, all review/lifecycle stamps, `reviewNote`, `rejectionReason` |
| Required | `name`, `slug`, `registrationNumber`, `phone`, `email`, `addressLine1`, `city`, `region`, `countryCode`, `status` |
| Deletion / retention | Never hard-deleted. `DEACTIVATED` is terminal. Documents follow §9.9. |
| Why the review fields live here (not a separate application table) | This is exactly the `Vendor` pattern already in the codebase (`status`, `reviewNote`, `reviewedAt`, `reviewedById`, `verificationStatus`). Company resubmissions increment `resubmissionCount` and replace documents; the document rows themselves retain history. |
| Representative information | The representative is the `User` that owns the account (`legalName`/`phone` come from `User` + the account's contact fields). Additional representative ID documents are `CourierDocument` rows with `type = REPRESENTATIVE_ID`. |
| How a shipment is associated with a company | **Through `ShipmentAssignment.companyId` only.** `DeliveryCompany` deliberately has **no** `shipments` relation, because `Shipment` has no `companyId`: one shipment can be offered to several companies over its life, and the *active* assignment is the authoritative link (README §10.1 lists "Approved Delivery Company" as an assignment target). A `Shipment.companyId` would duplicate that link and could disagree with it. |
| Company suspension / deactivation | Suspending a company does **not** silently cancel its shipments. The guard blocks new assignments immediately; existing `PENDING` assignments are cancelled by the Admin action, and any `ACCEPTED` assignment must be explicitly reassigned or cancelled with an audit entry. Shipments are never left in limbo by a status flip. |
| Pending companies | A company with `status <> APPROVED` cannot appear in the assignment pool, cannot have `ACTIVE` driver links used for work, and cannot accept a shipment. Enforced in the guard, not only in the UI. |

### 5.6 `DeliveryCompanyDriver` — company ↔ courier authorization (Class A)

```prisma
model DeliveryCompanyDriver {
  id          String              @id @default(uuid()) @db.Uuid
  companyId   String              @map("company_id") @db.Uuid
  company     DeliveryCompany     @relation(fields: [companyId], references: [id], onDelete: Restrict)
  courierId   String              @map("courier_id") @db.Uuid
  courier     CourierProfile      @relation("CompanyDriverCourier", fields: [courierId], references: [id], onDelete: Restrict)
  status      CompanyDriverStatus @default(INVITED)
  invitedById String?             @map("invited_by_id") @db.Uuid
  invitedBy   User?               @relation("CompanyDriverInviter", fields: [invitedById], references: [id], onDelete: SetNull)
  invitedAt   DateTime            @default(now()) @map("invited_at") @db.Timestamptz(6)
  acceptedAt  DateTime?           @map("accepted_at") @db.Timestamptz(6)
  suspendedAt DateTime?           @map("suspended_at") @db.Timestamptz(6)
  removedAt   DateTime?           @map("removed_at") @db.Timestamptz(6)
  createdAt   DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt   DateTime            @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@unique([companyId, courierId])
  @@index([courierId, status])
  @@index([companyId, status])
  @@map("delivery_company_drivers")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `companyId → delivery_companies.id` (`Restrict`); `courierId → courier_profiles.id` (`Restrict`); `invitedById → users.id` (`SetNull`) |
| Unique constraints | `(companyId, courierId)` — one membership row per pair, reactivation reuses it |
| Additional constraint | **[raw SQL]** `CREATE UNIQUE INDEX delivery_company_drivers_one_active_company ON delivery_company_drivers (courier_id) WHERE status = 'ACTIVE';` — a courier may be `ACTIVE` in at most one company at a time |
| Indexes | `(courierId, status)` for the authorization check on every courier request; `(companyId, status)` for the company roster |
| Nullable | `invitedById`, `acceptedAt`, `suspendedAt`, `removedAt` |
| Required | `companyId`, `courierId`, `status`, `invitedAt` |
| Deletion / retention | Never hard-deleted while the courier has assignments attributed to the company; use `REMOVED`. |
| Authorization rule | A courier acting on a company shipment must have an `ACTIVE` link **and** the company must be `APPROVED` **and** the courier must be `APPROVED`. |

### 5.7 `DeliveryVehicle` — vehicle registry (Class A)

```prisma
model DeliveryVehicle {
  id              String           @id @default(uuid()) @db.Uuid
  courierId       String?          @map("courier_id") @db.Uuid
  courier         CourierProfile?  @relation(fields: [courierId], references: [id], onDelete: Restrict)
  companyId       String?          @map("company_id") @db.Uuid
  company         DeliveryCompany? @relation(fields: [companyId], references: [id], onDelete: Restrict)
  type            VehicleType
  make            String?          @db.VarChar(60)
  model           String?          @db.VarChar(60)
  plateNumber     String?          @map("plate_number") @db.VarChar(20)
  countryCode     String           @map("country_code") @db.VarChar(2)
  photoKey        String?          @map("photo_key") @db.VarChar(200)
  registrationKey String?          @map("registration_key") @db.VarChar(200)
  insuranceExpiresAt DateTime?     @map("insurance_expires_at") @db.Date
  active          Boolean          @default(true)
  createdAt       DateTime         @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt       DateTime         @updatedAt @map("updated_at") @db.Timestamptz(6)

  shipments Shipment[]

  @@unique([countryCode, plateNumber])
  @@index([courierId, active])
  @@index([companyId, active])
  @@map("delivery_vehicles")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `courierId → courier_profiles.id` **or** `companyId → delivery_companies.id`. **[raw SQL]** `CHECK (num_nonnulls(courier_id, company_id) = 1)` |
| Unique constraints | `(countryCode, plateNumber)` — nullable plate, so bicycles/pedestrian couriers do not collide (Postgres treats `NULL`s as distinct) |
| Indexes | `(courierId, active)`, `(companyId, active)` |
| Nullable | owner columns, `make`, `model`, `plateNumber`, `photoKey`, `registrationKey`, `insuranceExpiresAt` |
| Required | `type`, `countryCode`, `active` |
| Deletion / retention | Soft `active = false`; hard delete only if no shipment references it. Shipments store `vehicleId` as an optional, non-restrictive reference (see §6). |
| Why both owners | The README requires the company to manage fleet vehicles **and** an individual courier to register their own. One table with an XOR owner avoids a duplicate `CompanyVehicle` model. |

### 5.8 `Shipment` — one per `VendorOrder` (Class A, the core model)

```prisma
model Shipment {
  id                String                @id @default(uuid()) @db.Uuid
  shipmentNumber    String                @unique @map("shipment_number") @db.VarChar(32)
  trackingNumber    String?               @unique @map("tracking_number") @db.VarChar(40)

  orderId           String                @map("order_id") @db.Uuid
  order             Order                 @relation(fields: [orderId], references: [id], onDelete: Restrict)
  vendorOrderId     String                @unique @map("vendor_order_id") @db.Uuid
  vendorOrder       VendorOrder           @relation(fields: [vendorOrderId], references: [id], onDelete: Restrict)
  vendorId          String                @map("vendor_id") @db.Uuid
  vendor            Vendor                @relation(fields: [vendorId], references: [id], onDelete: Restrict)

  status            ShipmentStatus        @default(PENDING)
  providerType      DeliveryProviderType  @default(SUPPLYHUB_COURIER)
  deliveryMethod    DeliveryMethod
  currency          String                @db.VarChar(3)
  deliveryFee       Decimal               @default(0) @map("delivery_fee") @db.Decimal(12, 2)
  pricingRuleKey    String?               @map("pricing_rule_key") @db.VarChar(120)

  // ---- Pickup snapshot (copied at creation; never re-read from Vendor) ----
  pickupName        String                @map("pickup_name") @db.VarChar(160)
  pickupContactName String?               @map("pickup_contact_name") @db.VarChar(120)
  pickupContactPhone String?              @map("pickup_contact_phone") @db.VarChar(20)
  pickupAddressLine1 String               @map("pickup_address_line1") @db.VarChar(200)
  pickupAddressLine2 String?              @map("pickup_address_line2") @db.VarChar(200)
  pickupCity        String?               @map("pickup_city") @db.VarChar(80)
  pickupRegion      String?               @map("pickup_region") @db.VarChar(80)
  pickupCountryCode String                @map("pickup_country_code") @db.VarChar(2)
  pickupLatitude    Decimal?              @map("pickup_latitude") @db.Decimal(10, 7)
  pickupLongitude   Decimal?              @map("pickup_longitude") @db.Decimal(10, 7)

  // ---- Destination snapshot (copied from Order at creation) ----
  recipientName     String                @map("recipient_name") @db.VarChar(120)
  recipientPhone    String?               @map("recipient_phone") @db.VarChar(20)
  recipientEmail    String?               @map("recipient_email") @db.VarChar(160)
  dropoffAddressLine1 String              @map("dropoff_address_line1") @db.VarChar(200)
  dropoffAddressLine2 String?             @map("dropoff_address_line2") @db.VarChar(200)
  dropoffCity       String                @map("dropoff_city") @db.VarChar(80)
  dropoffRegion     String                @map("dropoff_region") @db.VarChar(80)
  dropoffPostalCode String?               @map("dropoff_postal_code") @db.VarChar(20)
  dropoffCountryCode String               @map("dropoff_country_code") @db.VarChar(2)
  dropoffLatitude   Decimal?              @map("dropoff_latitude") @db.Decimal(10, 7)
  dropoffLongitude  Decimal?              @map("dropoff_longitude") @db.Decimal(10, 7)
  deliveryInstructions String?            @map("delivery_instructions") @db.Text

  // ---- Package / planning ----
  packageCount      Int                   @default(1) @map("package_count")
  weightGrams       Int?                  @map("weight_grams")
  vehicleId         String?               @map("vehicle_id") @db.Uuid
  vehicle           DeliveryVehicle?      @relation(fields: [vehicleId], references: [id], onDelete: SetNull)

  failureReason     DeliveryFailureReason? @map("failure_reason")
  failureNote       String?               @map("failure_note") @db.Text
  failureCount      Int                   @default(0) @map("failure_count")

  estimatedDeliveryAt DateTime?           @map("estimated_delivery_at") @db.Timestamptz(6)
  readyForPickupAt  DateTime?             @map("ready_for_pickup_at") @db.Timestamptz(6)
  pickedUpAt        DateTime?             @map("picked_up_at") @db.Timestamptz(6)
  deliveredAt       DateTime?             @map("delivered_at") @db.Timestamptz(6)
  failedAt          DateTime?             @map("failed_at") @db.Timestamptz(6)
  returnedAt        DateTime?             @map("returned_at") @db.Timestamptz(6)
  cancelledAt       DateTime?             @map("cancelled_at") @db.Timestamptz(6)

  createdAt         DateTime              @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt         DateTime              @updatedAt @map("updated_at") @db.Timestamptz(6)

  items         ShipmentItem[]
  assignments   ShipmentAssignment[]
  statusHistory ShipmentStatusHistory[]
  proofs        DeliveryProof[]

  // Class B inverse relations — added in M5, absent from the M1 schema snapshot:
  earnings      CourierEarning[]
  disputes      DeliveryDispute[]

  @@index([orderId])
  @@index([vendorId, status])
  @@index([status, createdAt])
  @@index([providerType, status])
  @@map("shipments")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` (uuid). `shipmentNumber` is the human-facing identifier. |
| Foreign keys | `orderId → orders.id` (`Restrict`), `vendorOrderId → vendor_orders.id` (`Restrict`, **unique**), `vendorId → vendors.id` (`Restrict`), `vehicleId → delivery_vehicles.id` (`SetNull`) |
| Unique constraints | `vendorOrderId` unique = **exactly one shipment per seller fulfillment group** (approved decision). `shipmentNumber` unique. `trackingNumber` unique but nullable. |
| Indexes | `(orderId)` buyer order page and parent-status derivation; `(vendorId, status)` seller fulfillment list; `(status, createdAt)` admin queue; `(providerType, status)` assignment pool |
| Nullable | All snapshot *optional* parts (`pickupAddressLine2`, `pickupCity/Region`, `recipientPhone/Email`, `dropoffAddressLine2`, `dropoffPostalCode`, `dropoffLatitude/Longitude`, `deliveryInstructions`), `weightGrams`, `vehicleId`, `pricingRuleKey`, `failureReason`, `failureNote`, all lifecycle stamps, `trackingNumber` |
| Required | `shipmentNumber`, `orderId`, `vendorOrderId`, `vendorId`, `status`, `providerType`, `deliveryMethod`, `currency`, `deliveryFee`, `pickupName`, `pickupAddressLine1`, `pickupCountryCode`, `recipientName`, `dropoffAddressLine1`, `dropoffCity`, `dropoffRegion`, `dropoffCountryCode`, `packageCount`, `failureCount` |
| Timestamps | `createdAt`, `updatedAt`, plus one stamp per milestone (`readyForPickupAt`, `pickedUpAt`, `deliveredAt`, `failedAt`, `returnedAt`, `cancelledAt`). Milestone stamps are denormalised **on purpose**: reports and SLA queries must not depend on parsing history. |
| Deletion / retention | Never hard-deleted. Cancellation is a status. Financial and dispute references depend on the row surviving. |
| Address snapshots | The buyer/seller names and addresses are **copied at creation**. No read path may join to `Vendor` or `BuyerAddress` to render a shipment address. This is what makes later edits harmless. |
| `deliveryFee` | The portion of `Order.shippingTotal` allocated to this seller group, stored as `Decimal`. For `STORE_PICKUP` it is `0`. It is never recomputed from a client value; it is copied from the server quote that produced the order. |
| `pricingRuleKey` | A **string snapshot** of the pricing rule version that produced `deliveryFee` (for example `2026-11-standard-dar`). Deliberately **not** a FK to `DeliveryPricingRule`: a FK would drag the Class B table into M1, and a string survives rule archival without a dangling reference. Nullable for legacy rows and store pickup. |
| `failureReason` / `failureNote` / `failureCount` | Denormalised summary of the **most recent** failed attempt, kept so the admin list and buyer tracking can show a reason without aggregating history. Every attempt is still recorded in `ShipmentStatusHistory` (§5.11) — the summary must never be treated as the audit record. |
| `trackingNumber` | Generated server-side (`SHP-…`/random suffix), separate from `shipmentNumber` so a provider can later supply its own external reference without a schema change. |
| Parent consistency | `orderId` is **derived from the `VendorOrder`** in the service layer, never accepted from the client. A `VendorOrder` belongs to exactly one `Order`, so the pair is internally consistent. The composite-FK option is evaluated and **rejected** in §6.3 (decision **D-FK** in §11.7). |

### 5.9 `ShipmentItem` — shipment contents (Class A)

```prisma
model ShipmentItem {
  id          String    @id @default(uuid()) @db.Uuid
  shipmentId  String    @map("shipment_id") @db.Uuid
  shipment    Shipment  @relation(fields: [shipmentId], references: [id], onDelete: Cascade)
  orderItemId String    @map("order_item_id") @db.Uuid
  orderItem   OrderItem @relation(fields: [orderItemId], references: [id], onDelete: Restrict)
  quantity    Int
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  @@unique([shipmentId, orderItemId])
  @@index([orderItemId])
  @@map("shipment_items")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `shipmentId → shipments.id` (`Cascade` — only safe because shipments are never deleted while their items matter); `orderItemId → order_items.id` (`Restrict`) |
| Unique constraints | `(shipmentId, orderItemId)` — one row per item per shipment |
| Indexes | `(orderItemId)` reverse lookup |
| Nullable | None |
| Required | `shipmentId`, `orderItemId`, `quantity` |
| Timestamps | `createdAt` only (append-only) |
| Why not read `VendorOrder.items` directly | Today they are identical, but the README requires a shipment to own its items, and splitting a group later must not need a migration. The row also records the shipped quantity independently of the ordered quantity. |
| Invariant | `Σ shipment_items.quantity` per order item must never exceed `order_items.quantity`; enforced in the service transaction. |

### 5.10 `ShipmentAssignment` — courier offer and acceptance (Class A)

```prisma
model ShipmentAssignment {
  id            String                   @id @default(uuid()) @db.Uuid
  shipmentId    String                   @map("shipment_id") @db.Uuid
  shipment      Shipment                 @relation(fields: [shipmentId], references: [id], onDelete: Restrict)
  courierId     String?                  @map("courier_id") @db.Uuid
  courier       CourierProfile?          @relation(fields: [courierId], references: [id], onDelete: Restrict)
  companyId     String?                  @map("company_id") @db.Uuid
  company       DeliveryCompany?         @relation(fields: [companyId], references: [id], onDelete: Restrict)
  status        ShipmentAssignmentStatus @default(PENDING)
  isActive      Boolean                  @default(true) @map("is_active")
  assignedById  String?                  @map("assigned_by_id") @db.Uuid
  assignedBy    User?                    @relation("ShipmentAssigner", fields: [assignedById], references: [id], onDelete: SetNull)
  note          String?                  @db.Text
  expiresAt     DateTime?                @map("expires_at") @db.Timestamptz(6)
  acceptedAt    DateTime?                @map("accepted_at") @db.Timestamptz(6)
  declinedAt    DateTime?                @map("declined_at") @db.Timestamptz(6)
  declineReason String?                  @map("decline_reason") @db.Text
  completedAt   DateTime?                @map("completed_at") @db.Timestamptz(6)
  createdAt     DateTime                 @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt     DateTime                 @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@index([shipmentId, isActive])
  @@index([courierId, status])
  @@index([courierId, createdAt])
  @@index([companyId, status])
  @@map("shipment_assignments")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `shipmentId → shipments.id` (`Restrict`); `courierId → courier_profiles.id` (`Restrict`, **nullable**); `companyId → delivery_companies.id` (`Restrict`, **nullable**); `assignedById → users.id` (`SetNull`) |
| Target rule | **[raw SQL]** `CHECK (courier_id IS NOT NULL OR company_id IS NOT NULL)` — every assignment must target a courier, a company, or both. A row with neither is meaningless and is rejected by the database. |
| Three valid shapes | **① Individual courier:** `courierId` set, `companyId` null. **② Company offer:** `companyId` set, `courierId` null until a driver accepts. **③ Company driver:** both set, and `courierId` must have an `ACTIVE` link to `companyId`. |
| Unique constraints | **[raw SQL]** `CREATE UNIQUE INDEX shipment_assignments_one_active ON shipment_assignments (shipment_id) WHERE is_active;` — **one active assignment per shipment**, the constraint the README requires and the one application code alone cannot guarantee under concurrency |
| Indexes | `(shipmentId, isActive)`, `(courierId, status)` courier task lists, `(courierId, createdAt)` history, `(companyId, status)` company task lists and "shipments for company X" queries |
| Nullable | `courierId`, `companyId`, `assignedById`, `note`, `expiresAt`, `acceptedAt`, `declinedAt`, `declineReason`, `completedAt` |
| Required | `shipmentId`, `status`, `isActive` (plus at least one of `courierId` / `companyId` by CHECK) |
| Timestamps | `createdAt`, `updatedAt` + `acceptedAt`/`declinedAt`/`completedAt` |
| Retention | Never deleted — reassignment history is an operational and dispute record. Because assignments are never deleted, they remain the durable link between a shipment and the company that handled it, even after completion. |
| Race-safe accept | Accept is a conditional write: `updateMany({ where: { id, status: 'PENDING', isActive: true }, data: { status: 'ACCEPTED', … } })` inside the transaction that also flips `Shipment.status`. A zero count means "already taken". |
| Company offer → driver accept | When a driver accepts a company-targeted offer, the same row is updated: `courierId = driver.courierId`, `acceptedAt = now`. No second assignment row is created, so the one-active index is never violated. |
| Unauthorized company guard | `companyId` is never accepted from the client. The service derives it from the driver's `ACTIVE` `DeliveryCompanyDriver` link, or from the Admin's explicit selection; a driver whose link is `SUSPENDED`/`REMOVED` cannot accept. |
| Company suspension | On company suspension, `PENDING` company assignments are cancelled (`status = CANCELLED`, `isActive = false`); an `ACCEPTED` assignment is **not** silently cancelled — the Admin must reassign or cancel it explicitly, with an audit entry. |
| Self-assignment guard | `courier.userId` must not equal the `Vendor.ownerId` of the shipment's seller. Enforced in the service layer and recorded in audit. |

### 5.11 `ShipmentStatusHistory` — append-only timeline (Class A)

```prisma
model ShipmentStatusHistory {
  id            String                 @id @default(uuid()) @db.Uuid
  shipmentId    String                 @map("shipment_id") @db.Uuid
  shipment      Shipment               @relation(fields: [shipmentId], references: [id], onDelete: Restrict)
  fromStatus    ShipmentStatus?        @map("from_status")
  toStatus      ShipmentStatus         @map("to_status")
  attemptNumber Int?                   @map("attempt_number")
  failureReason DeliveryFailureReason? @map("failure_reason")
  actorId       String?                @map("actor_id") @db.Uuid
  actor         User?                  @relation("ShipmentStatusActor", fields: [actorId], references: [id], onDelete: SetNull)
  actorRole     UserRole?              @map("actor_role")
  note          String?                @db.Text
  latitude      Decimal?               @db.Decimal(10, 7)
  longitude     Decimal?               @db.Decimal(10, 7)
  createdAt     DateTime               @default(now()) @map("created_at") @db.Timestamptz(6)

  @@index([shipmentId, createdAt])
  @@index([toStatus, createdAt])
  @@map("shipment_status_history")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `shipmentId → shipments.id` (`Restrict`); `actorId → users.id` (`SetNull` — deleting an admin must not erase the event, only the link) |
| Unique constraints | None — repeated transitions are legitimate (failed → re-attempt → delivered) |
| Indexes | `(shipmentId, createdAt)` is the timeline query and must be the covering order; `(toStatus, createdAt)` for SLA/operations reporting |
| Nullable | `fromStatus`, `attemptNumber`, `failureReason`, `actorId`, `actorRole`, `note`, `latitude`, `longitude` |
| Required | `shipmentId`, `toStatus`, `createdAt` |
| Timestamps | `createdAt` only — append-only, never updated |
| Retention | Retained for the life of the shipment plus the dispute window. This is the audit record for "who moved this parcel and when". |
| `attemptNumber` | Set on every transition belonging to a delivery attempt (starts at 1, increments on each retry). It is the per-attempt grouping key, so `FAILED` rows from different attempts are distinguishable without a separate attempts table (§5.19). |
| `failureReason` | Set **only** on a `toStatus = FAILED` row (and on a `RETURNED` row where a reason applies). This is the authoritative failure record; `Shipment.failureReason` is a denormalised summary of the latest one. |
| `actorRole` | Snapshotted at write time so a later role change cannot rewrite history. |
| Location columns | Only populated when the actor is the courier and consent is on; used to draw the timeline map. Not a ping table. |

### 5.12 `DeliveryProof` — proof of delivery (Class A)

```prisma
model DeliveryProof {
  id             String            @id @default(uuid()) @db.Uuid
  shipmentId     String            @map("shipment_id") @db.Uuid
  shipment       Shipment          @relation(fields: [shipmentId], references: [id], onDelete: Restrict)
  type           DeliveryProofType
  attempt        Int               @default(1)
  otpHash        String?           @map("otp_hash") @db.VarChar(128)
  otpExpiresAt   DateTime?         @map("otp_expires_at") @db.Timestamptz(6)
  otpVerifiedAt  DateTime?         @map("otp_verified_at") @db.Timestamptz(6)
  otpAttempts    Int               @default(0) @map("otp_attempts")
  recipientName  String?           @map("recipient_name") @db.VarChar(120)
  photoKey       String?           @map("photo_key") @db.VarChar(200)
  signatureKey   String?           @map("signature_key") @db.VarChar(200)
  latitude       Decimal?          @db.Decimal(10, 7)
  longitude      Decimal?          @db.Decimal(10, 7)
  notes          String?           @db.Text
  capturedById   String?           @map("captured_by_id") @db.Uuid
  capturedBy     User?             @relation("DeliveryProofCapturer", fields: [capturedById], references: [id], onDelete: SetNull)
  capturedAt     DateTime          @default(now()) @map("captured_at") @db.Timestamptz(6)
  createdAt      DateTime          @default(now()) @map("created_at") @db.Timestamptz(6)

  @@unique([shipmentId, type, attempt])
  @@index([shipmentId, capturedAt])
  @@map("delivery_proofs")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `shipmentId → shipments.id` (`Restrict`); `capturedById → users.id` (`SetNull`) |
| Unique constraints | `(shipmentId, type, attempt)` — one proof of each type per attempt; a retry after a failed attempt increments `attempt` instead of overwriting |
| Indexes | `(shipmentId, capturedAt)` |
| Nullable | `otpHash`, `otpExpiresAt`, `otpVerifiedAt`, `recipientName`, `photoKey`, `signatureKey`, `latitude`, `longitude`, `notes`, `capturedById` |
| Required | `shipmentId`, `type`, `attempt`, `capturedAt` |
| Timestamps | `capturedAt` + `createdAt` |
| Retention | Media retained for the dispute window (recommend 24 months), then purged with an audit entry. Proof rows themselves are never deleted. |
| OTP storage | Only a **salted hash** plus expiry and attempt counter. The plaintext OTP exists only in the outbound message. Never logged, never returned by any API. |
| Media keys | Must live under the **private** `delivery-proofs/` namespace (§9.1), never under `products/`. |

### 5.13 `DeliveryZone` — geography and fee bands (Class B)

```prisma
model DeliveryZone {
  id            String   @id @default(uuid()) @db.Uuid
  code          String   @unique @db.VarChar(64)
  name          String   @db.VarChar(120)
  countryCode   String   @map("country_code") @db.VarChar(2)
  region        String   @db.VarChar(80)
  district      String?  @db.VarChar(80)
  ward          String?  @db.VarChar(80)
  currency      String   @db.VarChar(3)
  baseFee       Decimal  @default(0) @map("base_fee") @db.Decimal(12, 2)
  perKmFee      Decimal  @default(0) @map("per_km_fee") @db.Decimal(12, 2)
  minFee        Decimal  @default(0) @map("min_fee") @db.Decimal(12, 2)
  maxDistanceKm Decimal? @map("max_distance_km") @db.Decimal(10, 3)
  active        Boolean  @default(true)
  createdAt     DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt     DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  pricingRules DeliveryPricingRule[]

  @@index([countryCode, region, district, active])
  @@index([active])
  @@map("delivery_zones")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Unique constraints | `code` — a deterministic, human-authored key (`tz-dar-es-salaam-kinondoni`). **Not** a unique constraint on `(region, district, ward)`, because nullable `ward`/`district` make that unreliable in Postgres. |
| Indexes | `(countryCode, region, district, active)` for lookup; `(active)` for the admin list |
| Nullable | `district`, `ward`, `maxDistanceKm` |
| Required | `code`, `name`, `countryCode`, `region`, `currency`, `baseFee`, `perKmFee`, `minFee`, `active` |
| Deletion / retention | Deactivate (`active = false`). Never delete a zone referenced by an active pricing rule. Historical shipments keep their fee and `pricingRuleKey`, so a deleted zone cannot change past charges. |
| Currency | Explicit per zone; the platform does not assume a single currency. |

### 5.14 `DeliveryPricingRule` — versioned pricing policy (Class B)

```prisma
model DeliveryPricingRule {
  id              String              @id @default(uuid()) @db.Uuid
  key             String              @unique @db.VarChar(120)
  type            DeliveryPricingType
  priority        Int                 @default(100)
  currency        String              @db.VarChar(3)
  zoneId          String?             @map("zone_id") @db.Uuid
  zone            DeliveryZone?       @relation(fields: [zoneId], references: [id], onDelete: Restrict)
  vendorId        String?             @map("vendor_id") @db.Uuid
  vendor          Vendor?             @relation(fields: [vendorId], references: [id], onDelete: Restrict)
  flatFee         Decimal?            @map("flat_fee") @db.Decimal(12, 2)
  perKmFee        Decimal?            @map("per_km_fee") @db.Decimal(12, 2)
  minFee          Decimal?            @map("min_fee") @db.Decimal(12, 2)
  maxDistanceKm   Decimal?            @map("max_distance_km") @db.Decimal(10, 3)
  freeThreshold   Decimal?            @map("free_threshold") @db.Decimal(12, 2)
  weightUpToGrams Int?                @map("weight_up_to_grams")
  effectiveFrom   DateTime            @default(now()) @map("effective_from") @db.Timestamptz(6)
  effectiveTo     DateTime?           @map("effective_to") @db.Timestamptz(6)
  active          Boolean             @default(true)
  note            String?             @db.Text
  createdById     String?             @map("created_by_id") @db.Uuid
  createdBy       User?               @relation("DeliveryPricingCreator", fields: [createdById], references: [id], onDelete: SetNull)
  createdAt       DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt       DateTime            @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@index([active, type, priority])
  @@index([effectiveFrom, effectiveTo])
  @@index([zoneId])
  @@index([vendorId])
  @@map("delivery_pricing_rules")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Unique constraints | `key` — the version identifier (`2026-11-standard-dar`). Rules are **never edited in place**; a change creates a new key and closes `effectiveTo` on the old one. |
| Indexes | `(active, type, priority)` resolver order; `(effectiveFrom, effectiveTo)` validity window; `(zoneId)`, `(vendorId)` |
| Nullable | `zoneId`, `vendorId`, `flatFee`, `perKmFee`, `minFee`, `maxDistanceKm`, `freeThreshold`, `weightUpToGrams`, `effectiveTo`, `note`, `createdById` |
| Required | `key`, `type`, `priority`, `currency`, `effectiveFrom`, `active` |
| Money columns | Explicit `Decimal` columns rather than a JSON blob, so amounts stay type-safe and auditable. A JSON `config` column was rejected because it invites float/string money bugs. |
| Deletion / retention | Deactivate + close the window. Historical rules are kept so past quotes remain explainable. |
| `WEIGHT` rules | Cannot be used until product weight data exists — see Q5. |

### 5.15 `CourierEarning` — one per delivered shipment (Class B)

```prisma
model CourierEarning {
  id               String              @id @default(uuid()) @db.Uuid
  courierId        String              @map("courier_id") @db.Uuid
  courier          CourierProfile      @relation(fields: [courierId], references: [id], onDelete: Restrict)
  // Context only — the company the courier was driving for. NEVER a second payee.
  companyId        String?             @map("company_id") @db.Uuid
  company          DeliveryCompany?    @relation(fields: [companyId], references: [id], onDelete: Restrict)
  shipmentId       String              @unique @map("shipment_id") @db.Uuid
  shipment         Shipment            @relation(fields: [shipmentId], references: [id], onDelete: Restrict)
  payoutId         String?             @map("payout_id") @db.Uuid
  payout           CourierPayout?      @relation(fields: [payoutId], references: [id], onDelete: Restrict)
  currency         String              @db.VarChar(3)
  grossAmount      Decimal             @map("gross_amount") @db.Decimal(12, 2)
  commissionAmount Decimal             @default(0) @map("commission_amount") @db.Decimal(12, 2)
  adjustmentAmount Decimal             @default(0) @map("adjustment_amount") @db.Decimal(12, 2)
  netAmount        Decimal             @map("net_amount") @db.Decimal(12, 2)
  status           CourierEarningStatus @default(PENDING)
  entryKey         String              @unique @map("entry_key") @db.VarChar(160)
  earnedAt         DateTime            @default(now()) @map("earned_at") @db.Timestamptz(6)
  reversedAt       DateTime?           @map("reversed_at") @db.Timestamptz(6)
  reversalReason   String?             @map("reversal_reason") @db.Text
  createdAt        DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt        DateTime            @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@index([courierId, status, earnedAt])
  @@index([payoutId])
  @@index([companyId, status])
  @@map("courier_earnings")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Unique constraints | `shipmentId` unique — **prevents duplicate earnings for the same shipment** (explicit requirement). `entryKey` unique — idempotency key (`earning:<shipmentId>`), mirroring `CommissionLedger.entryKey`. |
| Foreign keys | `courierId`, `shipmentId`, `payoutId?`, `companyId?` — all `Restrict` |
| Indexes | `(courierId, status, earnedAt)` earnings dashboard; `(payoutId)` payout composition; `(companyId, status)` |
| Nullable | `companyId`, `payoutId`, `reversedAt`, `reversalReason` |
| Required | `courierId`, `shipmentId`, `currency`, `grossAmount`, `commissionAmount`, `adjustmentAmount`, `netAmount`, `status`, `entryKey` |
| Timestamps | `earnedAt`, `createdAt`, `updatedAt`, `reversedAt` |
| Integrity | Created **only** when a shipment reaches `DELIVERED`, inside the same transaction as the status change. `netAmount = gross − commission + adjustment`, validated server-side before insert. Reversals are new state on the same row (`REVERSED` + reason), never deletion. |
| Never client-supplied | The amount is derived from the shipment's `deliveryFee` and the active pricing rule/commission basis. No API accepts a courier-submitted amount. |
| **Ownership (proposed, requires approval — D-OWN)** | The earning belongs to the **individual courier who performed the delivery** (`courierId` is required). `companyId` records *who the courier was driving for* and grants the company **read visibility only**. It is not a payee and not a second ownership column. See §8.2 for the alternatives and why this one is recommended. |
| Double-payment prevention | Three independent **database** guards (the full layered set is in §8.4): ① `shipmentId` is `UNIQUE`, so one delivery can never produce two earnings; ② `payoutId` is a single scalar, so an earning can belong to at most one payout; ③ a payout may only attach earnings whose `status = AVAILABLE` and whose `courierId` matches the payout's `courierId`. |

### 5.16 `CourierPayout` — manual Admin payout (Class B)

```prisma
model CourierPayout {
  id              String              @id @default(uuid()) @db.Uuid
  courierId       String              @map("courier_id") @db.Uuid
  courier         CourierProfile      @relation(fields: [courierId], references: [id], onDelete: Restrict)
  status          CourierPayoutStatus @default(PENDING)
  amount          Decimal             @db.Decimal(12, 2)
  currency        String              @db.VarChar(3)
  paymentMethod   String?             @map("payment_method") @db.VarChar(32)
  reference       String?             @unique @db.VarChar(64)
  note            String?             @db.Text
  periodStart     DateTime            @map("period_start") @db.Timestamptz(6)
  periodEnd       DateTime            @map("period_end") @db.Timestamptz(6)
  requestedAt     DateTime            @default(now()) @map("requested_at") @db.Timestamptz(6)
  createdById     String?             @map("created_by_id") @db.Uuid
  createdBy       User?               @relation("CourierPayoutCreator", fields: [createdById], references: [id], onDelete: SetNull)
  approvedAt      DateTime?           @map("approved_at") @db.Timestamptz(6)
  approvedById    String?             @map("approved_by_id") @db.Uuid
  approvedBy      User?               @relation("CourierPayoutApprover", fields: [approvedById], references: [id], onDelete: SetNull)
  processedAt     DateTime?           @map("processed_at") @db.Timestamptz(6)
  paidAt          DateTime?           @map("paid_at") @db.Timestamptz(6)
  failedAt        DateTime?           @map("failed_at") @db.Timestamptz(6)
  reconciledAt    DateTime?           @map("reconciled_at") @db.Timestamptz(6)
  failureMessage  String?             @map("failure_message") @db.Text
  createdAt       DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt       DateTime            @updatedAt @map("updated_at") @db.Timestamptz(6)

  earnings CourierEarning[]

  @@index([courierId, status])
  @@index([status, createdAt])
  @@index([periodStart, periodEnd])
  @@map("courier_payouts")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Unique constraints | `reference` unique (nullable) — the external transaction reference an Admin records after a manual transfer |
| Foreign keys | `courierId` (required, `Restrict`), `createdById?`, `approvedById?` (`SetNull`) |
| **Payee (proposed, requires approval — D-OWN)** | `courierId` is the **only** payee. There is no `companyId`: a company is never paid by this table. If the platform later decides companies are paid directly, that is a separate, approved design that adds a payee discriminator — it is **not** modelled here. |
| Indexes | `(courierId, status)`, `(status, createdAt)`, `(periodStart, periodEnd)` |
| Nullable | `paymentMethod`, `reference`, `note`, `createdById`, `approvedAt`, `approvedById`, `processedAt`, `paidAt`, `failedAt`, `reconciledAt`, `failureMessage` |
| Required | `courierId`, `status`, `amount`, `currency`, `periodStart`, `periodEnd`, `requestedAt` |
| Timestamps | Full lifecycle: `requestedAt → approvedAt → processedAt → paidAt` with `failedAt` / `reconciledAt` branches |
| Money | `amount` is the sum of the attached `CourierEarning.netAmount` rows, recomputed server-side at approval time; a mismatch blocks approval. |
| Why not `Payout` | `Payout.vendorId` is required and seller-scoped. Couriers are not vendors. A nullable second owner on `Payout` would allow a courier payout to be counted as seller revenue in every existing report. |
| `PAID` guard | Cannot be set without `reference` **or** an explicit Admin confirmation note, and never without an audit entry. No automated gateway exists by design. |

### 5.17 `DeliveryDispute` — failures and disputes (Class B)

```prisma
model DeliveryDispute {
  id             String                 @id @default(uuid()) @db.Uuid
  shipmentId     String                 @map("shipment_id") @db.Uuid
  shipment       Shipment               @relation(fields: [shipmentId], references: [id], onDelete: Restrict)
  raisedById     String?                @map("raised_by_id") @db.Uuid
  raisedBy       User?                  @relation("DisputeRaiser", fields: [raisedById], references: [id], onDelete: SetNull)
  raisedByRole   UserRole?              @map("raised_by_role")
  againstParty   DeliveryDisputeParty   @map("against_party")
  reason         DeliveryFailureReason? 
  description    String                 @db.Text
  status         DeliveryDisputeStatus  @default(OPEN)
  resolution     String?                @db.Text
  resolvedById   String?                @map("resolved_by_id") @db.Uuid
  resolvedBy     User?                  @relation("DisputeResolver", fields: [resolvedById], references: [id], onDelete: SetNull)
  resolvedAt     DateTime?              @map("resolved_at") @db.Timestamptz(6)
  createdAt      DateTime               @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime               @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@index([shipmentId])
  @@index([status, createdAt])
  @@index([againstParty, status])
  @@map("delivery_disputes")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Unique constraints | None — a shipment can attract multiple disputes over its life |
| Indexes | `(shipmentId)`, `(status, createdAt)` admin queue, `(againstParty, status)` |
| Nullable | `raisedById`, `raisedByRole`, `reason`, `resolution`, `resolvedById`, `resolvedAt` |
| Required | `shipmentId`, `againstParty`, `description`, `status` |
| Deletion / retention | Never deleted. Closing is a status. |
| Financial effect | **None by default.** No automatic charge or penalty — the README explicitly forbids it without configured rules and review. Refunds continue to go through the existing `Refund` model. |

### 5.18 `Notification` — persistent per-user events (Class A)

```prisma
model Notification {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  user      User      @relation("UserNotifications", fields: [userId], references: [id], onDelete: Cascade)
  type      String    @db.VarChar(64)
  titleKey  String    @map("title_key") @db.VarChar(120)
  bodyKey   String    @map("body_key") @db.VarChar(160)
  data      Json?
  readAt    DateTime? @map("read_at") @db.Timestamptz(6)
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  @@index([userId, readAt, createdAt])
  @@index([userId, type])
  @@map("notifications")
}
```

| Aspect | Decision |
|---|---|
| Primary key | `id` |
| Foreign keys | `userId → users.id`, `onDelete: Cascade` (notifications have no audit value) |
| Unique constraints | None |
| Indexes | `(userId, readAt, createdAt)` = unread badge + list; `(userId, type)` |
| Nullable | `data`, `readAt` |
| Required | `userId`, `type`, `titleKey`, `bodyKey` |
| Timestamps | `createdAt` only + `readAt` |
| i18n | Stores **keys**, not rendered English. The client renders with the active locale. This is what keeps the five-locale parity rule intact. |
| Retention | Purge read notifications after 90 days and unread after 180 (configurable), via a scheduled job. Never a source of truth for shipment state. |
| `type` as `String` | Deliberately not an enum: notification types are a UI concern that will grow with every phase, and an enum would force a migration per new toast. Validated by a Zod enum in `src/features/notifications/`. |

### 5.19 Shipment status lifecycle, retries and returns (Class A)

This section is the authoritative state machine. The backend validates every transition against it; the UI only offers the transitions the actor is allowed to perform.

#### 5.19.1 Status meanings

| Status | Meaning | Terminal? |
|---|---|---|
| `PENDING` | Shipment created at checkout; seller has not finished preparing it. | No |
| `READY_FOR_PICKUP` | Seller packed and released the parcel; waiting for a courier, or waiting for the buyer (store pickup). | No |
| `ASSIGNED` | Offered to a courier or company; not yet accepted. | No |
| `ACCEPTED` | Courier/driver accepted; en route to the seller. | No |
| `ARRIVED_AT_PICKUP` | Courier at the seller's location. | No |
| `PICKED_UP` | Parcel is with the courier (or seller, for seller delivery). | No |
| `IN_TRANSIT` | Moving towards the buyer. | No |
| `OUT_FOR_DELIVERY` | Final leg. | No |
| `DELIVERED` | Delivered and confirmed with proof. | **Yes** |
| `FAILED` | **This attempt** failed. The shipment still exists and can be retried. | No — **recoverable** |
| `RETURNED` | Parcel returned to and received by the seller. | **Yes** |
| `CANCELLED` | No delivery will occur (order cancelled, seller withdrew, or Admin abandoned). | **Yes** |

`FAILED` is deliberately **not** terminal. Treating it as terminal would force a second shipment for the same `VendorOrder`, which the approved one-shipment-per-group constraint forbids.

#### 5.19.2 Transition table

Actors: **S** = seller that owns the shipment, **C** = assigned courier/driver, **A** = Admin, **X** = system (order cancellation).

| # | From | To | Actor | Preconditions / notes |
|---|---|---|---|---|
| 1 | `PENDING` | `READY_FOR_PICKUP` | S | Parcel packed; sets `readyForPickupAt`. Emits seller→buyer notification. |
| 2 | `PENDING` | `CANCELLED` | A, X | Order cancelled before any dispatch; sets `cancelledAt`. |
| 3 | `READY_FOR_PICKUP` | `ASSIGNED` | A | `providerType ≠ SELLER`; creates a `ShipmentAssignment` (`PENDING`). |
| 4 | `READY_FOR_PICKUP` | `DELIVERED` | S | **`STORE_PICKUP` only.** Collection verified with proof (§5.12); sets `deliveredAt`. |
| 5 | `READY_FOR_PICKUP` | `PICKED_UP` | S | **`SELLER_DELIVERY` only.** Seller takes the parcel; sets `pickedUpAt`. |
| 6 | `ASSIGNED` | `ACCEPTED` | C | Active assignment accepted atomically; sets `acceptedAt` on the assignment. |
| 7 | `ASSIGNED` | `READY_FOR_PICKUP` | A | Offer declined, expired, or withdrawn; assignment closed, no active assignment remains. |
| 8 | `ASSIGNED` | `CANCELLED` | A | Shipment abandoned before pickup. |
| 9 | `ACCEPTED` | `ARRIVED_AT_PICKUP` | C | Courier reached the seller. |
| 10 | `ACCEPTED` | `FAILED` | C | Cannot reach the seller; `failureReason` required. |
| 11 | `ACCEPTED` | `READY_FOR_PICKUP` | A | Assignment cancelled and shipment re-offered. |
| 12 | `ARRIVED_AT_PICKUP` | `PICKED_UP` | C | Package verified and collected; sets `pickedUpAt`. |
| 13 | `ARRIVED_AT_PICKUP` | `FAILED` | C | Seller not ready / package not available; `failureReason` required. |
| 14 | `PICKED_UP` | `IN_TRANSIT` | C | Courier departs with the parcel. |
| 15 | `PICKED_UP` | `FAILED` | C | Damage or loss discovered immediately; `failureReason` required. |
| 16 | `IN_TRANSIT` | `OUT_FOR_DELIVERY` | C | Final leg begins. |
| 17 | `IN_TRANSIT` | `FAILED` | C | Unreachable destination / lost; `failureReason` required. |
| 18 | `OUT_FOR_DELIVERY` | `DELIVERED` | C | **Proof of delivery required** (§5.12); sets `deliveredAt`. |
| 19 | `OUT_FOR_DELIVERY` | `FAILED` | C | Buyer unavailable / refused; `failureReason` required. |
| 20 | `PICKED_UP` | `IN_TRANSIT` | S | **`SELLER_DELIVERY` only** (seller is the courier). |
| 21 | `IN_TRANSIT` | `OUT_FOR_DELIVERY` | S | **`SELLER_DELIVERY` only.** |
| 22 | `OUT_FOR_DELIVERY` | `DELIVERED` | S | **`SELLER_DELIVERY` only**, proof required. |
| 23 | `FAILED` | `ASSIGNED` | A | **Retry with a different courier/company.** New assignment row; previous closed. |
| 24 | `FAILED` | `READY_FOR_PICKUP` | A | **Retry later** (e.g. buyer asked for another day). No assignment until re-offered. |
| 25 | `FAILED` | `RETURNED` | A | Return authorised after the seller confirms receipt. Sets `returnedAt`. |
| 26 | `FAILED` | `CANCELLED` | A | Delivery abandoned; no return. |
| 27 | `RETURNED` | — | — | Terminal. |
| 28 | `DELIVERED` | — | — | Terminal. |
| 29 | `CANCELLED` | — | — | Terminal. |

**Any transition not in this table is rejected**, including "skip ahead" moves such as `PENDING → DELIVERED` for courier delivery, and any move out of a terminal state. There is no `DELIVERED → FAILED`; a post-delivery problem is a `DeliveryDispute`, not a status rollback.

#### 5.19.3 Retry semantics — the same shipment is reused

- A retry **never** creates a second `Shipment`. `Shipment.vendorOrderId` is unique, and the approved architecture is one shipment per fulfillment group.
- Each attempt is identified by `attemptNumber`, which increments on every `FAILED` transition and is stamped on the subsequent history rows and on `DeliveryProof.attempt`.
- The previous `ShipmentAssignment` is closed (`isActive = false`, `status = CANCELLED`) inside the same transaction that writes `FAILED`, so the one-active-assignment index is free for the retry.
- `Shipment.failureCount` increments; `failedAt` is overwritten with the latest failure; `failureReason`/`failureNote` hold the latest reason.
- **All** prior failures remain in `ShipmentStatusHistory` (with their own `failureReason` and `attemptNumber`). The summary fields on `Shipment` are for display only and must never be used as the audit record.
- A new `DeliveryProof` row for the retry uses the incremented `attempt`, so an old OTP or photo can never satisfy a later attempt (`@@unique([shipmentId, type, attempt])`).

**Why no `DeliveryAttempt` table.** A dedicated attempts table would duplicate rows that `ShipmentStatusHistory` already stores, and it would need its own migration and backfill. The two extra columns (`attemptNumber`, `failureReason`) give per-attempt queries such as `WHERE to_status = 'FAILED' AND attempt_number = 2` without a new table. If per-attempt metadata grows beyond this (for example per-attempt ETA, distance, or courier payout), a dedicated table should be proposed separately — it is **not** part of M1.

#### 5.19.4 Return process

1. A shipment reaches `FAILED` with a reason that implies the parcel is still with the courier (`BUYER_UNAVAILABLE`, `BUYER_REFUSED`, `INCORRECT_ADDRESS`, `UNREACHABLE_DESTINATION`).
2. **Admin** authorises the return: `FAILED → RETURNED`. No other role may initiate it.
3. The courier hands the parcel back; the **seller** confirms receipt (a note on the history row).
4. `RETURNED` is terminal for that shipment. It **does not** cancel the parent order and **does not** trigger a refund by itself.
5. Any money movement stays in the existing `Refund` flow, reviewed by an Admin. No automatic charge or penalty is applied (README §16).
6. `PACKAGE_LOST` / `PACKAGE_DAMAGED` normally lead to a `DeliveryDispute` rather than a return, because there is nothing to hand back.

#### 5.19.5 Parent-order isolation

A failed or returned shipment must never affect its siblings:

- Only the shipment that changed is updated. No bulk update across `shipments` is permitted.
- `recomputeOrderFulfillment(orderId)` (§6.5) treats `FAILED` and `RETURNED` as **not delivered** and never maps them to `Order.status = CANCELLED`.
- `DELIVERED` for the parent requires **every** shipment of the order to be `DELIVERED`. One failed shipment therefore blocks completion — which is correct — but does not alter the status of the others.
- A `CANCELLED` shipment counts as "will not deliver". If all siblings are terminal and none delivered, the order remains in its paid/fulfilment state for Admin review rather than being auto-cancelled.

#### 5.19.6 `ShipmentAssignmentStatus` lifecycle

| From | To | Actor | Notes |
|---|---|---|---|
| `PENDING` | `ACCEPTED` | C | Atomic conditional update; `isActive` stays `true`. |
| `PENDING` | `DECLINED` | C | `declinedAt`, `declineReason`; `isActive = false`; shipment returns to `READY_FOR_PICKUP` or is re-offered. |
| `PENDING` | `EXPIRED` | A / system | `expiresAt` passed; `isActive = false`. |
| `PENDING` | `CANCELLED` | A | Admin withdraws the offer; `isActive = false`. |
| `ACCEPTED` | `COMPLETED` | C / A | Shipment reached `DELIVERED`; `completedAt`, `isActive = false`. |
| `ACCEPTED` | `CANCELLED` | A | Reassignment or failure; `isActive = false`. |
| `DECLINED` / `EXPIRED` / `CANCELLED` / `COMPLETED` | — | — | Terminal. |

Exactly one assignment may have `isActive = true` per shipment, enforced by the partial unique index in M2.

---

## 6. Existing model integration (Deliverable 3)

### 6.1 Exact back-relation additions (the only edits to existing models)

These are the **complete** changes required in existing model blocks. No existing field, index, constraint, or enum value is removed or renamed.

```prisma
model User {
  // ... all existing fields and relations unchanged ...

  // ---- Added in M1 (Class A) ----
  courierProfile              CourierProfile?          @relation("CourierProfile")
  deliveryCompany             DeliveryCompany?         @relation("DeliveryCompanyOwner")
  buyerAddresses              BuyerAddress[]           @relation("BuyerAddresses")
  reviewedCourierApplications CourierApplication[]     @relation("CourierApplicationReviewer")
  reviewedCourierDocuments    CourierDocument[]        @relation("CourierDocumentReviewer")
  reviewedDeliveryCompanies   DeliveryCompany[]        @relation("DeliveryCompanyReviewer")
  invitedCompanyDrivers       DeliveryCompanyDriver[]  @relation("CompanyDriverInviter")
  shipmentAssignments         ShipmentAssignment[]     @relation("ShipmentAssigner")
  shipmentStatusEvents        ShipmentStatusHistory[]  @relation("ShipmentStatusActor")
  deliveryProofs              DeliveryProof[]          @relation("DeliveryProofCapturer")
  notifications               Notification[]           @relation("UserNotifications")

  // ---- Added in M5 (Class B inverse relations only; no columns) ----
  deliveryPricingRules        DeliveryPricingRule[]    @relation("DeliveryPricingCreator")
  createdCourierPayouts       CourierPayout[]          @relation("CourierPayoutCreator")
  approvedCourierPayouts      CourierPayout[]          @relation("CourierPayoutApprover")
  raisedDisputes              DeliveryDispute[]        @relation("DisputeRaiser")
  resolvedDisputes            DeliveryDispute[]        @relation("DisputeResolver")
}

model Vendor {
  // ... unchanged ...
  shipments            Shipment[]              // M1
  deliveryPricingRules DeliveryPricingRule[]   // M5
}

model Order {
  // ... unchanged ...
  shipments Shipment[]   // M1
}

model VendorOrder {
  // ... unchanged ...
  shipment Shipment?     // M1
}

model OrderItem {
  // ... unchanged ...
  shipmentItems ShipmentItem[]   // M1
}
```

Everything else in `User`, `Vendor`, `Order`, `VendorOrder`, `OrderItem`, `Payment`, `Refund`, `CommissionLedger`, `Payout`, and `AuditLog` stays byte-for-byte identical.

**Critical migration note.** Prisma requires both sides of a relation to exist. The M1 schema snapshot therefore contains **only** the M1 lines above; the M5 lines are added to `schema.prisma` in the same change that creates the five Class B tables. Adding an inverse field emits **no SQL**, so M5 touches no M1 table.

### 6.2 Relation-by-relation rationale

This table covers **every** relation in the design, on both sides, including models that are entirely new. Class B rows are marked **M5 only**. Where a relation is optional, the nullability and the reason are stated.

| Model | Relationship | Cardinality | Behaviour and reasoning |
|---|---|---|---|
| **`User`** | → `CourierProfile` | 1 : 0..1 | `CourierProfile.userId` is unique. Only a user with `role = COURIER` should have one; enforced in the service layer because Postgres cannot express "role implies row". |
| | → `DeliveryCompany` | 1 : 0..1 | `DeliveryCompany.userId` is unique. Only `role = DELIVERY_COMPANY`. |
| | → `BuyerAddress` | 1 : N | Cascade delete. Any authenticated user could keep addresses; the checkout guard still requires `CUSTOMER` for `canCheckout`. |
| | → `Notification` | 1 : N | Cascade delete. |
| | → reviewer / actor / assigner / approver relations | 1 : N each | All `onDelete: SetNull`. Deleting an Admin must never destroy delivery or financial history. |
| **`Vendor`** | → `Shipment` | 1 : N | `Shipment.vendorId` `Restrict`. This is the seller that owns the fulfillment group; it is **not** used for address rendering (snapshots are). Added in M1. |
| | → `DeliveryPricingRule` | 1 : N | **M5 only.** Optional seller-specific pricing; a rule tied to a deleted seller is meaningless, so `Restrict` keeps sellers with pricing history undeletable, consistent with existing vendor rules. |
| **`Order`** | → `Shipment` | 1 : N | One shipment per `VendorOrder`, therefore N = number of distinct sellers on the order. `Restrict`. Added in M1. |
| **`VendorOrder`** | → `Shipment` | 1 : 0..1 | `vendorOrderId` is `@unique`. This is the approved one-shipment-per-fulfillment-group rule expressed as a database constraint. Added in M1. |
| **`OrderItem`** | → `ShipmentItem` | 1 : N | `Restrict`. An order item that has been placed on a shipment cannot be deleted. Added in M1. |
| **`DeliveryCompany`** | → `ShipmentAssignment` | 1 : N | `ShipmentAssignment.companyId` (`Restrict`, nullable). **This is the only link between a company and a shipment.** `DeliveryCompany` has no `shipments` relation because `Shipment` has no `companyId` — a shipment can be offered to several companies over its life, and the active assignment is the authority (README §10.1). |
| | → `CourierEarning` | 1 : N | **M5 only.** Read-visibility context for company-managed deliveries. Not a payee (D-OWN). |
| **`ShipmentAssignment`** | → `DeliveryCompany` | N : 1 (optional) | Nullable, so an individual-courier assignment stays valid. A `CHECK` requires at least one of `courierId` / `companyId`. |
| **`CourierProfile`** | → `CourierApplication` | 1 : N | `Restrict`. Applications are never deleted, so a courier's review history survives. |
| | → `DeliveryCompanyDriver` | 1 : N | `Restrict`, relation name `CompanyDriverCourier` (the same table also relates to `DeliveryCompany`). History of company membership is retained after removal. |
| | → `DeliveryVehicle` | 1 : N | `Restrict`. A vehicle with shipment history cannot be deleted; `active = false` instead. |
| | → `ShipmentAssignment` | 1 : N | Optional on the assignment side (`courierId` nullable) so a company-targeted offer can exist before a driver accepts. |
| | → `CourierEarning`, `CourierPayout` | 1 : N | **M5 only.** The courier is the sole payee of both (D-OWN). |
| | → `DeliveryCompanyDriver` | 1 : N | `Restrict`. The company's driver roster. |
| | → `DeliveryVehicle` | 1 : N | `Restrict`. Company fleet. |
| | → `CourierDocument` | 1 : N | `Restrict`. Company business documents; XOR with `courierApplicationId`. |
| **`CourierApplication`** | → `CourierDocument` | 1 : N | `Restrict`. Individual-courier documents; XOR with `companyId`. |
| **`Shipment`** | → `ShipmentItem` | 1 : N | `Cascade` — items are owned by the shipment and are meaningless without it; shipments themselves are never deleted. |
| | → `ShipmentAssignment` | 1 : N | `Restrict`. Full offer/accept/reassign history is retained. |
| | → `ShipmentStatusHistory` | 1 : N | `Restrict`. Append-only timeline; never deleted. |
| | → `DeliveryProof` | 1 : N | `Restrict`. Per-attempt proof is retained for the dispute window. |
| | → `DeliveryVehicle` | N : 0..1 | `SetNull`. A vehicle reference is operational metadata, not ownership; losing it must not block a delivery record. |
| | → `CourierEarning`, `DeliveryDispute` | 1 : N | **M5 only.** One earning maximum (enforced by unique `shipmentId`); disputes may be several. |
| **`DeliveryZone`** | → `DeliveryPricingRule` | 1 : N | **M5 only.** `Restrict`; a zone referenced by a rule cannot be deleted, only deactivated. |
| **`Payment`** | *no direct relation* | — | Deliberate. `Order.shippingTotal` already contains the delivery fee that was charged, and `Payment` is order-scoped. Adding `Payment.shipmentId` would imply partial per-shipment payment, which the current gateway flow does not support. Traceability is `Shipment → VendorOrder → Order → Payment`. |
| **`Payout`** | *no change, no relation* | — | Vendor payouts remain untouched. Courier payouts are a separate table (§5.16) with the courier as the only payee. |
| **`AuditLog`** | *no structural change* | — | New `AuditAction` values only. Recommended `targetType` strings: `shipment`, `courier`, `courier_document`, `delivery_company`, `courier_payout`, `delivery_zone`, `delivery_pricing_rule`, `delivery_dispute`. |

### 6.3 Shipment ↔ order consistency

A shipment carries three order-related references. Their consistency is guaranteed as follows:

1. **`vendorOrderId`** is the authoritative anchor. The service loads the `VendorOrder` first, then derives `orderId` and `vendorId` from it.
2. **`orderId`** is never accepted from a request body. Because `VendorOrder` has exactly one `Order`, the derived pair is always correct.
3. **`vendorId`** is likewise derived from `VendorOrder.vendorId`.

**Composite-FK evaluation (decision D-FK — rejected).** A composite foreign key on `(vendorOrderId, orderId)` would make a mismatched pair impossible at the storage layer. It was evaluated and rejected for three concrete reasons:

- Prisma requires a unique constraint on the referenced fields, so `VendorOrder` would need an extra `@@unique([id, orderId])` — a redundant index on an existing table.
- Prisma does not allow the same scalar column to participate in two relation field sets, so `orderId` could not be used by both the `order` relation and a `vendorOrder` composite relation. Achieving it would need an extra composite column (for example `order_vendor_key`) duplicating data.
- The invariant is already structurally safe: `VendorOrder.orderId` is immutable and `Shipment.orderId` is derived from the loaded `VendorOrder` inside a transaction. A wrong pair requires a code defect, not a user action.

**Adopted instead:** single-column FKs plus (a) derivation from the `VendorOrder` in the service, (b) a validation step in the shipment-creation transaction that asserts `vendorOrder.orderId === orderId && vendorOrder.vendorId === vendorId`, and (c) an optional raw-SQL trigger for defence in depth. This is recorded as **D-FK** in §11.7 and does **not** require approval to remain as-is, because it preserves the approved unique constraint without adding columns to an existing table.

### 6.4 Historical immutability (snapshots)

| Data | Where it is copied from | When | Why it can never change afterwards |
|---|---|---|---|
| `pickupName`, `pickupContactName`, `pickupContactPhone`, `pickupAddressLine1/2`, `pickupCity`, `pickupRegion`, `pickupCountryCode`, `pickupLatitude/Longitude` | `Vendor` | Shipment creation, inside the order-placement transaction | No update path exists. A seller editing `Vendor.address` later writes only to `vendors`. |
| `recipientName`, `recipientPhone`, `recipientEmail`, `dropoffAddressLine1/2`, `dropoffCity`, `dropoffRegion`, `dropoffPostalCode`, `dropoffCountryCode`, `dropoffLatitude/Longitude` | `Order` (which itself came from checkout) | Shipment creation | `BuyerAddress` is editable; `Order` and `Shipment` copies are not. |
| `deliveryFee`, `currency`, `deliveryMethod`, `providerType` | Server-computed quote at checkout | Shipment creation | Copied from the persisted order, never recomputed from a client value. |
| `shipmentNumber`, `trackingNumber` | Generated server-side | Shipment creation | Unique; never reused. |

**Rule for implementers:** any query that renders a shipment address must read `shipment.*` columns. A `join` to `Vendor` or `BuyerAddress` for an address is a defect, even if it "looks the same today".

### 6.5 Deriving parent `Order.status` without breaking payments

`OrderStatus` is **not** extended. The parent status remains the coarse, payment-compatible view, and it is derived from shipments with the existing "all siblings" aggregation style already used in `src/features/checkout/vendor-actions.ts`.

**Authority order:** `Shipment.status` → `VendorOrder.status` → `Order.status`.

| Condition across **all** shipments of the order | Derived `VendorOrder.status` | Derived `Order.status` |
|---|---|---|
| Any shipment `PENDING` / `READY_FOR_PICKUP` / `ASSIGNED` / `ACCEPTED` / `ARRIVED_AT_PICKUP` | `PROCESSING` | `PROCESSING` |
| All shipments at least `PICKED_UP` (or `DELIVERED`) | `SHIPPED` | `SHIPPED` |
| All shipments `DELIVERED` | `DELIVERED` | `DELIVERED` |
| Any shipment `FAILED` / `RETURNED` | stays `PROCESSING` or `SHIPPED` (never auto-`CANCELLED`) | unchanged |
| Any shipment `CANCELLED` and no active sibling | `CANCELLED` **only if** the whole vendor order is cancelled through the existing cancellation path | unchanged unless the existing cancel flow runs |
| Order not yet `PAID` | unchanged (`AWAITING_PAYMENT` / `EXPIRED`) | unchanged |

**Sibling isolation is a hard rule.** A transition on one shipment must never write to another shipment, and must never bulk-update `Order.status` directly. The recomputation function is the only writer of `VendorOrder.status` / `Order.status`, and it reads every sibling before deciding. In particular:

- One `DELIVERED` shipment does **not** complete the order while any sibling is not `DELIVERED`.
- One `FAILED` shipment does **not** cancel, fail, or delay the status of its siblings.
- One `CANCELLED` shipment does **not** cancel the order unless the existing cancellation flow runs for the whole order.
- `FAILED` and `RETURNED` never map to `OrderStatus.CANCELLED` and never trigger a refund by themselves (§5.19.5).

Non-negotiable rules encoded in that table:

- **`AWAITING_PAYMENT → PAID` stays exclusively webhook-driven.** No shipment transition may set `PAID`.
- **`DELIVERED` requires every shipment delivered.** One delivered parcel never completes a multi-seller order (README §8.3).
- **Failure never auto-cancels a paid order.** `FAILED`/`RETURNED` leave the order in its current paid/fulfilment state; money movement stays in the existing `Refund` flow.
- **`STORE_PICKUP` shipments** are marked `DELIVERED` when the seller confirms buyer collection; they participate in the same aggregation.
- **Backward compatibility:** orders that predate shipments have no `shipment` rows. The aggregation must treat "no shipments" as "use the legacy `VendorOrder.status`", so historical orders keep their current statuses and the existing seller status button keeps working during the transition.

**Recommended implementation shape** (not code to write now): a single `recomputeOrderFulfillment(orderId, tx)` function that reads all shipments and all vendor orders and applies the table above. Both the shipment transition action and the legacy `updateVendorOrderStatusAction` call it, so the two paths cannot disagree.

### 6.6 Payment and refund interaction

- `Order.total` already includes `shippingTotal`; shipment `deliveryFee` values are an **allocation** of that total, not an additional charge. Their sum must equal `Order.shippingTotal` (validated at creation).
- Refunds remain order-scoped (`Refund.orderId`, `Refund.paymentId`). A per-shipment refund is out of scope; if it is ever needed it must be a new approved design, not an implicit side effect of a shipment status.
- `CommissionLedger` is untouched. Courier earnings are a separate ledger and never enter seller commission reporting.

---

## 7. Courier and delivery company architecture (Deliverable 4)

### 7.1 Identity model — one `User`, one role, one profile

```
users (role = COURIER)          ──1:1──▶ courier_profiles ──1:N──▶ courier_applications ──1:N──▶ courier_documents
users (role = DELIVERY_COMPANY) ──1:1──▶ delivery_companies ──1:N──▶ delivery_company_drivers ◀──N:1── courier_profiles
                                                          └──1:N──▶ delivery_vehicles
                                                          └──1:N──▶ courier_documents (companyId)
```

- **No duplicate identities.** A courier is a row in `users` plus a row in `courier_profiles`. Login, password hashing (Argon2), email verification (`AccountToken`), password reset, and session revocation (`sessionVersion`) are all reused unchanged.
- **`User.role` stays single-valued.** This is a deliberate constraint: the existing guards, `canCheckout`, and `getPostSignInDestination` all assume one role. Multi-role users (a customer who is also a courier) are **not** supported in this phase; that is Q1.
- **`CourierProfile.userId` / `DeliveryCompany.userId` are unique**, so a user can never own two courier profiles or two companies.

### 7.2 Session and authorization extension

The NextAuth `jwt` callback currently selects `role`, `status`, `sessionVersion`, and `vendor{…}`. It must be extended — additively — to also select:

```ts
courier: { select: { id: true, status: true } },
deliveryCompany: { select: { id: true, status: true } },
```

and mirror them into the token/session as `courierId`, `courierStatus`, `companyId`, `companyStatus` (exactly parallel to the existing `vendorId`, `vendorStatus`, `vendorVerificationStatus`). The existing claims and all current branches remain untouched.

New guards (same file/pattern as the existing ones):

| Guard | Allows when |
|---|---|
| `requireCourier()` | `role === COURIER`, `user.status === ACTIVE`, `courierProfile` exists |
| `requireApprovedCourier()` | above **and** `courierProfile.status === APPROVED` |
| `requireDeliveryCompany()` | `role === DELIVERY_COMPANY`, `user.status === ACTIVE`, company exists |
| `requireApprovedDeliveryCompany()` | above **and** `company.status === APPROVED` |
| `requireAdmin()` | unchanged |
| `requireShipmentActor(shipmentId)` | Admin, **or** the seller that owns the shipment, **or** the buyer that owns the parent order, **or** the courier with an active assignment, **or** an `ACTIVE` driver of the assigned company |

### 7.3 Company drivers

- A company invites an existing `COURIER` user by email → `DeliveryCompanyDriver` row with `status = INVITED`.
- The courier accepts → `status = ACTIVE`, `acceptedAt` set. The **partial unique index** guarantees one active company per courier.
- The company can `SUSPEND` or `REMOVE`; history is retained and `removedAt` is stamped.
- A company **never** creates a login for a driver. If a driver has no account, the company must invite them to register as a `COURIER` first. This avoids shadow identities and keeps accountability per person.

### 7.4 How approval controls access

| State | Login | View own application | Accept assignments | Appear in dispatch pool |
|---|---|---|---|---|
| `User.status = SUSPENDED` | ❌ (existing callback returns `null`) | ❌ | ❌ | ❌ |
| `CourierProfile.status = PENDING` / `REJECTED` / `DEACTIVATED` | ✅ (can see status) | ✅ | ❌ | ❌ |
| `CourierProfile.status = SUSPENDED` | ✅ | ✅ | ❌ | ❌ |
| `CourierProfile.status = APPROVED`, `availability = OFFLINE` | ✅ | ✅ | ❌ (must go online) | ❌ |
| `CourierProfile.status = APPROVED`, `availability = ONLINE`/`ON_DELIVERY` | ✅ | ✅ | ✅ | ✅ |
| Company `APPROVED` + driver link `ACTIVE` | ✅ | ✅ | ✅ (company shipments) | ✅ |
| Company `SUSPENDED`/`DEACTIVATED` | ✅ | ✅ | ❌ | ❌ |

Because `CourierProfile.status` is read from the database on every JWT refresh **and** re-checked in the guard on every mutation, suspending a courier takes effect without waiting for a token to expire. The guard must re-read status from the DB (not trust the token) for any state-changing action — this mirrors how `requireApprovedVendor` already behaves.

### 7.5 Ownership and authorization enforcement

Every courier/shipment mutation resolves the actor server-side and never trusts an ID from the client:

- `acceptAssignment(assignmentId)` → loads the assignment, verifies it targets this actor (either `assignment.courierId === actor.courierId`, **or** `assignment.companyId` matches the actor's `ACTIVE` company link and the actor is a driver of it), `status = PENDING`, `isActive`, `expiresAt` in the future, courier `APPROVED`, user `ACTIVE`.
- `updateShipmentStatus(shipmentId, to)` → verifies an **active accepted** assignment for this courier, validates the transition against the graph in §5.19.2, and writes history + shipment in one transaction.
- `submitProof(shipmentId, …)` → same ownership check plus "shipment is in a state that accepts proof" (§5.19.2 rows 18 and 22).
- `listCourierDeliveries()` → `where: { assignments: { some: { courierId: actor.courierId } } }`. Never a client-supplied courier ID.
- `listCompanyDeliveries()` → `where: { assignments: { some: { companyId: actor.companyId } } }`, and only for a company user whose status is `APPROVED`.
- Company actions additionally require `DeliveryCompanyDriver.status = ACTIVE` for the acting courier, the company `APPROVED`, and `companyId` matching the shipment's active assignment. A driver whose link is `SUSPENDED`/`REMOVED` is rejected even if a stale assignment still names them.
- Seller actions require `shipment.vendorId === actor.vendorId` (same pattern as `requireApprovedVendor` + per-vendor `where`).
- Buyer actions require `shipment.order.customerId === actor.id`.
- **`companyId` is never read from a request body.** It is derived from the driver's active link, or set by an Admin from an approved-company list.
- Reassignment (`SHIPMENT_REASSIGNED`) is Admin-only and closes the previous assignment in the same transaction.

### 7.6 Company registration and the individual-application workflow (decision D-APP)

**Selected: Option A — company registration is owned by `DeliveryCompany`; `CourierApplication` is individual-courier only.** This is a decision requiring your approval, not an established requirement.

| Aspect | Option A (selected, proposed) | Option B (rejected for now) |
|---|---|---|
| Company review record | Fields on `DeliveryCompany` (`status`, `submittedAt`, `reviewedAt/By`, `reviewNote`, `rejectionReason`, `resubmissionCount`) | A `CourierApplication` row with a re-added `COMPANY` owner discriminator plus a `companyId` link |
| Consistency with existing code | Mirrors `Vendor`, which already stores its own review lifecycle on the same row | Introduces a second review mechanism alongside the `Vendor` pattern |
| Admin queue | Two queries (individual applications, company applications) rendered by one Admin screen | One query, at the cost of a polymorphic owner |
| Risk | A shared queue needs a small union query | A `COMPANY` application with no `DeliveryCompany` row is representable — exactly the inconsistency this correction removes |
| Document handling | `CourierDocument.companyId` for company documents | Same, plus an application link |

Why Option A: the two registrations collect different fields (README §4.3 vs §4.4), have different documents, and the codebase already has a proven "review fields on the entity" pattern in `Vendor`. Option B would create two ways to express company approval, which is the ambiguity flagged in this review.

**Relationship chain under Option A:** `User(DELIVERY_COMPANY)` → `DeliveryCompany` (review lifecycle) → `DeliveryCompanyDriver` (drivers) → `DeliveryVehicle` (fleet) → `CourierDocument(companyId)` (documents) → `ShipmentAssignment.companyId` (work).

**Pending-company rules:** a company that is not `APPROVED` cannot be selected for assignment, cannot have its drivers accept work, and cannot appear in any dispatch list. Its drivers may still exist and be `INVITED`/`ACTIVE` for onboarding, but the guard rejects work until the company is approved. A company cannot approve itself, and an Admin cannot review a company they own.

If you prefer Option B, the delta is additive and does not invalidate anything else: re-add an owner discriminator to `CourierApplication`, add `companyId String? @unique` with a `DeliveryCompany` relation, and make `courierId` nullable under a CHECK that exactly one owner is set. That change would be proposed separately and would not affect any other model.

### 7.7 Conflicting role assumptions to fix at implementation time

| Location | Assumption | Required change |
|---|---|---|
| `src/server/auth/policies.ts` → `canCheckout` | `role === "CUSTOMER"` | unchanged — couriers must not check out as couriers |
| `getPostSignInDestination` | maps `VENDOR` → studio, else account | add `COURIER` → `/courier/dashboard`, `DELIVERY_COMPANY` → `/courier/company` |
| `src/features/identity/actions.ts` sign-up | `accountType` `CUSTOMER`/`SELLER` | couriers register through `/courier/register`, not the buyer form; do not widen the buyer form |
| Admin user management | lists/filters by `UserRole` | new roles must be excluded from buyer lists and shown under a delivery filter |
| `requireApprovedVendor` | vendor-only gating | unchanged; add parallel courier guard rather than overloading it |
| `UserRole` exhaustiveness | `Record<UserRole, …>` maps will fail to compile | that is desirable — it surfaces every branch that needs a decision |

---

## 8. Financial data design (Deliverable 5)

### 8.1 Ledger separation

| Money | Table | Payee (who receives) | Context / visibility | Source of truth |
|---|---|---|---|---|
| Buyer payment | `Payment` (unchanged) | — | — | gateway webhook |
| Seller revenue / platform commission / provider fee | `CommissionLedger` (unchanged) | `Vendor` | — | payment webhook + commission rule |
| Seller payout | `Payout` (unchanged) | `Vendor` | — | Admin manual workflow |
| **Courier pay** | **`CourierEarning`** | **`CourierProfile` only** | `companyId` = who the courier drove for (read-only) | delivered `Shipment` |
| **Courier payout** | **`CourierPayout`** | **`CourierProfile` only** | `courierId` only; no company payee column | Admin manual workflow |

Courier money never touches `Payout`, `CommissionLedger`, or seller reports. A delivery company is **never** a payee of `CourierEarning` or `CourierPayout` in this design.

### 8.2 Ownership of courier earnings and payouts (decision **D-OWN** — requires approval)

The README requires both individual couriers and approved delivery companies, and allows a company's drivers to perform deliveries. That leaves a real ambiguity: **who is owed the delivery fee?** The schema must not answer this implicitly, because an implicit answer is how double payment happens.

Three models were evaluated. Only the first is proposed.

| Model | Earning row owner | `CourierPayout` payee | Double-pay risk | Fit with the README |
|---|---|---|---|---|
| **A — Courier is the only payee (proposed)** | `courierId` required; `companyId` optional context | `courierId` only | **Low.** One earning per shipment, one payee per earning, one payout per earning. | Company work is performed by a person; the platform pays that person. Company-to-driver settlement is a commercial arrangement outside the platform. |
| **B — Company is the payee for company work** | `companyId` required when `companyId` context is set; `courierId` optional | Either courier **or** company, discriminated by a payee type | **High.** Needs a payee discriminator, a second payout table or a polymorphic payee, and a rule preventing the same delivery being paid to both the driver and the company. | Plausible, but requires an explicit commercial decision and a company settlement ledger that does not exist. |
| **C — Split payment (courier + company share)** | Two earning rows or a split column per shipment | Two payouts per period | **Highest.** Requires split rules, two payout lifecycles, and reconciliation between them. | Not requested by the README; explicitly deferred. |

**Proposed: Model A.** Concretely:

- `CourierEarning.courierId` is **required** and is the only payee.
- `CourierEarning.companyId` is **optional context only** — it records which company the courier was driving for at delivery time, so the company can see the work. It is **not** a payee, **not** an ownership column, and **not** a second source of truth.
- `CourierPayout.courierId` is **required** and is the only payee. There is no `companyId` on `CourierPayout`.
- A company user sees earnings for shipments assigned to its drivers, **read-only**. A company cannot request, approve, or receive a payout.

**Why this is a decision and not a requirement.** The README states that companies can be assigned shipments and that couriers earn for deliveries, but it does not state whether a company is paid by the platform and then settles with its drivers, or whether drivers are paid directly. Model A is the only option that is safe to implement now: it cannot double-pay, it needs no settlement ledger, and moving to Model B or C later is **additive** (a new payee discriminator plus a company settlement table), not a rewrite.

**If you choose Model B or C**, the delta is contained but must be designed before M5: add a payee discriminator, make `courierId`/`companyId` mutually exclusive under a CHECK, add a company settlement record, and add a guard that a shipment's fee can be paid exactly once across both payees. **M1 is unaffected either way**, because `CourierEarning` and `CourierPayout` are Class B and are not created in M1.

### 8.3 Earning creation rules

1. Created **only** in the transaction that sets `Shipment.status = DELIVERED`.
2. `shipmentId` is `UNIQUE` → the database, not the application, prevents a duplicate earning for the same delivery.
3. `entryKey` (`earning:<shipmentId>`) is also unique, giving idempotent re-processing if a webhook or retry runs twice.
4. Amounts are computed from the persisted shipment and the pricing rule **version recorded on the shipment**:

```
grossAmount      = shipment.deliveryFee                     -- server-persisted Decimal
commissionAmount = round(grossAmount * basisPoints / 10000)  -- Decimal, never float
adjustmentAmount = 0 unless an Admin adjustment is recorded (audited)
netAmount        = grossAmount - commissionAmount + adjustmentAmount
```

5. `currency` is copied from the shipment; mixed-currency payouts are rejected.
6. **Historical fee preservation.** `grossAmount` comes from `Shipment.deliveryFee`, which was copied from the server quote at order time and is never recomputed. `Shipment.pricingRuleKey` records the rule version that produced it. Editing, deactivating, or deleting a pricing rule or zone therefore **cannot** change a past earning — a property the Class B pricing tables must not be allowed to break.
7. If the shipment is later reversed (dispute resolved against the courier), the row becomes `REVERSED` with `reversedAt`/`reversalReason`. **It is never deleted**, and it is excluded from payout selection.
8. Nothing in the earning path accepts a client-supplied amount. The courier UI is read-only for money.
9. A shipment that is `FAILED`, `RETURNED`, or `CANCELLED` **never** creates an earning. Only `DELIVERED` does, which is why a failed-then-retried shipment can still produce exactly one earning — on the attempt that finally succeeds.

### 8.4 Manual payout workflow (Admin-only, no payment integration)

```
Courier requests (optional)   ──▶  CourierPayout(status = PENDING)
Admin reviews earnings        ──▶  attaches AVAILABLE earnings, recomputes amount
Admin approves                ──▶  status = APPROVED, approvedAt/approvedById, earnings remain AVAILABLE
Admin marks processing        ──▶  status = PROCESSING, processedAt
Admin records manual transfer ──▶  status = PAID, paidAt, reference, earnings → PAID
Failure                       ──▶  status = FAILED, failedAt, failureMessage, earnings released to AVAILABLE
Reconciliation                ──▶  status = RECONCILED, reconciledAt
Rejection / cancellation      ──▶  REJECTED / CANCELLED, earnings released
```

**Transition table** (actor: **A** = Admin, **C** = courier, **X** = system):

| From | To | Actor | Evidence required | Ledger effect |
|---|---|---|---|---|
| — | `PENDING` | C / A | Courier request, or Admin creates a batch | Earnings attached but still `AVAILABLE` |
| `PENDING` | `APPROVED` | A (not the courier) | Amount equals Σ attached `netAmount`; all earnings `AVAILABLE` and owned by this courier | None |
| `PENDING` | `CANCELLED` | C / A | — | Earnings detached, remain `AVAILABLE` |
| `APPROVED` | `PROCESSING` | A | — | None |
| `APPROVED` / `PROCESSING` | `PAID` | A | `reference` **or** explicit confirmation note, plus `AuditAction.COURIER_PAYOUT_PAID` | Earnings → `PAID` |
| `APPROVED` / `PROCESSING` | `FAILED` | A | `failureMessage` | Earnings → `AVAILABLE` |
| `FAILED` | `PENDING` | A | Re-opened batch, amount recomputed | Earnings re-attached only if still `AVAILABLE` |
| `PAID` | `RECONCILED` | A | Bank/manual statement match | None; reconciliation only |
| `PENDING` / `APPROVED` | `REJECTED` | A | Reason | Earnings → `AVAILABLE` |
| `PAID` | `CANCELLED` | — | **Not allowed** | A paid batch is corrected by a reversal earning, never by cancelling the payout |

Guards (each one closes a specific double-payment path):

1. A payout can only include `AVAILABLE` earnings whose `courierId` matches the payout's `courierId`. **No company matching is performed, because a company is not a payee** (D-OWN).
2. `amount` must equal the sum of attached `netAmount` values at approval time; a mismatch blocks the transition.
3. `PAID` requires `reference` **or** an explicit Admin confirmation note, plus an `AuditAction.COURIER_PAYOUT_PAID` entry. No gateway call exists by design.
4. An earning already attached to a `PENDING`, `APPROVED`, `PROCESSING`, `PAID`, or `RECONCILED` payout cannot be attached to a second payout. This is enforced by `CourierEarning.payoutId` plus a conditional update in the same transaction that writes the payout, not by a UI check.
5. `PAID` is irreversible in place. A correction is a new `REVERSED` earning with a reason; the original `PAID` earning is never edited back to `AVAILABLE`.
6. Admin cannot approve or pay a batch they created **and** the courier owns (self-dealing guard, consistent with the courier-application self-approval guard).
7. Every status change writes `AuditLog` with actor, from, to, amount, and currency.

### 8.5 Auditability and reporting

- `CourierEarning` rows are immutable except for status/reversal fields.
- `CourierPayout.reference` gives an external reconciliation anchor without integrating with a bank.
- Reports derive from persisted rows only: `SUM(netAmount) WHERE status = 'PAID'` is paid earnings; `SUM(netAmount) WHERE status = 'AVAILABLE'` is payable balance. No totals are cached on the courier profile, so a bug can never create a phantom balance.
- Admin adjustments are recorded as `adjustmentAmount` plus an audit entry and a note; they are never applied by editing `grossAmount`.

---

## 9. Security and data integrity (Deliverable 6)

### 9.1 Private document storage — new key namespaces

The current `STORAGE_KEY_PATTERN` accepts **only** `products/<uuid>/<uuid>.<image-ext>`, and `/media/[...key]` serves only matching keys with `public, immutable` caching. Delivery documents must therefore live in namespaces that **can never** match that pattern:

| Namespace | Example key | Used by |
|---|---|---|
| `courier-documents/` | `courier-documents/<applicationOrCompanyId>/<documentId>.pdf` | `CourierDocument.storageKey` |
| `delivery-proofs/` | `delivery-proofs/<shipmentId>/<proofId>.jpg` | `DeliveryProof.photoKey`, `signatureKey` |
| `vehicles/` | `vehicles/<ownerId>/<vehicleId>.jpg` | `DeliveryVehicle.photoKey`, `registrationKey` |

Rules:

- These prefixes **must be explicitly rejected** by `isStorageKey()` and by the `/media` route at implementation time. A separate private resolver serves them.
- They are also **excluded from the PWA cache allowlist** and carry `Cache-Control: private, no-store`.
- The bucket (or local directory) is separate from the public product bucket where the deployment supports it. Local development may share the filesystem but must use a non-public path.
- Objects are addressed by **database ID**, never by a user-supplied path, so path traversal is structurally impossible.

### 9.2 Authorized access only

A dedicated route (e.g. `GET /api/delivery/documents/[documentId]`) is the **only** way to read a delivery document:

1. `requireActor()`.
2. Load `CourierDocument` by ID and resolve its owner.
3. Allow when the actor is:
   - an **Admin**, always;
   - the **owning courier** (`courierApplication.courier.userId === actor.id`), for their own documents;
   - the **owning company** (`company.userId === actor.id`), for company documents.
4. Otherwise return **404** (not 403) so document IDs are not enumerable.
5. Stream the object with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.
6. Write `AuditLog` for Admin access to identity documents (actor, document ID, timestamp) — access to NIDA material must be traceable.
7. Short-lived signed URL (S3 presign, ≤ 60 s) where the adapter supports it; the app route redirects to the signed URL rather than proxying bytes.

**Never**: put a document key in a public page, a `next/image` source, an OG tag, a notification payload, or a log line.

### 9.3 File type and content validation

| Check | Rule |
|---|---|
| Declared type | Allowlist only: `image/jpeg`, `image/png`, `image/webp`, `application/pdf` |
| Extension | Derived **server-side** from the validated content type — never from the client filename |
| Magic bytes | Read the first bytes and verify the signature (`%PDF-`, `\xFF\xD8\xFF`, `\x89PNG`, `RIFF….WEBP`). A mismatch is rejected even if the declared type is allowed. |
| Size | Per-type limit (e.g. 10 MB images, 15 MB PDFs) enforced before and after buffering |
| Filename | Discarded. Only `type`, `byteSize`, `contentHash` are stored. |
| Image dimensions | Reasonable max (e.g. 8000×8000) to stop decompression bombs |
| Duplicate / tamper | `contentHash` (SHA-256) stored; recomputed on read for audit exports |
| Malware | Out of scope for this phase; documented as a gap if the deployment requires it |

This closes the existing gap where vendor verification uploads take the extension from the client filename and validate size only.

### 9.4 NIDA and sensitive identity data

- The NIDA **card image** is a `CourierDocument` with `type = NIDA_CARD`, private and Admin-only.
- The NIDA **number** is not stored as plain text. Recommended: store a keyed hash plus the last four digits for support ("ends 1234"). If a recoverable value is legally required, it must be encrypted with an application key from `getServerEnv()`, never logged, and never returned to a client.
- Phone numbers, dates of birth, and residential addresses are personal data: they are returned only to the owner, to an Admin, and (for the operational subset: name + operational phone) to the seller on the active handover and to the courier performing the delivery.
- `logger` calls must never include identity numbers, document keys, OTPs, or full addresses. Log `shipmentId`/`documentId` instead.
- Admin list views show masked values (`•••• 1234`), with full detail only on the review screen, which writes an audit entry.

### 9.5 Shipment ownership and assignment constraints

| Constraint | Enforcement |
|---|---|
| One active assignment per shipment | Partial unique index `(shipment_id) WHERE is_active` |
| Assignment must target a courier, a company, or both | Raw-SQL `CHECK (courier_id IS NOT NULL OR company_id IS NOT NULL)` |
| A company-targeted offer may be accepted only by one of its `ACTIVE` drivers | Guard reads `DeliveryCompanyDriver` for `(courierId, companyId)` with `status = ACTIVE`; the `companyId` is never taken from the request body |
| Courier must be approved + active + online | Guard re-reads DB on every mutation |
| Company driver must be `ACTIVE` and company `APPROVED` | Guard + assignment service |
| Courier cannot deliver their own sale | `courier.userId !== shipment.vendor.ownerId` check in service + audit |
| Courier cannot accept an expired offer | `expiresAt > now()` in the conditional update |
| Buyer/seller can only see their own shipments | `where` clauses derived from the actor, never from request IDs |
| Status transitions are a fixed graph | Pure transition map + conditional update; invalid transitions return a typed error |
| Shipment fee cannot be edited after creation | No update path; adjustments require an Admin action with audit |
| Proof can only be submitted by the assigned courier | Active accepted assignment required |

### 9.6 Location privacy and consent

- `CourierProfile.locationConsentAt` records explicit consent. If null, **no** location is written anywhere.
- Location is captured only while `availability` is `ONLINE`/`ON_DELIVERY` and only in the context of an active shipment.
- Buyers see a **coarse** state (status + ETA + last known point for their own shipment). They never see continuous tracking of a courier between deliveries.
- Sellers see pickup-relevant state only.
- Admins see operational location for active shipments, with audit.
- No public endpoint returns a courier position. No shipment endpoint returns another buyer's location.
- Retention: `lastLatitude/lastLongitude` are cleared when the courier goes `OFFLINE` and are excluded from data exports.

### 9.7 Proof-of-delivery protection

- OTP: 6 digits, generated server-side, valid ≤ 10 minutes, max 5 attempts (`otpAttempts`), stored as a salted hash only. Delivery requires a matching, unexpired, unverified OTP record.
- Photo/signature: private namespace, served only through the authorized route, with the same `no-store` policy.
- Proof rows are append-only per attempt; a failed attempt cannot be overwritten by a later successful one.
- `capturedById` plus `capturedAt` plus the shipment assignment identify who produced the proof. A proof submitted after the assignment was cancelled is rejected.
- Buyers may view proof for **their** shipment only; sellers may view proof for **their** shipment only.

### 9.8 Audit logging

Every one of these writes `AuditLog` with actor, action, `targetType`, `targetId`, and a small metadata object (IDs, from/to, amounts — never documents or identity numbers):

- courier application submit / review / approve / reject / resubmit-request / suspend / deactivate
- document upload and document review
- company submit / approve / reject / suspend
- driver link / unlink
- shipment create / assign / reassign / accept / decline / status change / deliver / fail / return / cancel
- proof recorded (type only)
- pricing rule and zone change
- earning create / reverse
- payout request / approve / pay / fail / reconcile
- dispute open / resolve
- admin document access

### 9.9 Retention and deletion policy

| Data | Retention | Deletion behaviour |
|---|---|---|
| `BuyerAddress` | Until buyer deletes | Soft delete (`deletedAt`), hard purge after 30 days |
| `CourierProfile`, `DeliveryCompany` | Life of account + 7 years (financial link) | Never hard-deleted; `DEACTIVATED`; personal fields redacted after the legal window |
| `CourierDocument` | 7 years after account closure (identity/business records) | Soft delete, object purge with audit |
| `Shipment`, `ShipmentItem`, `ShipmentStatusHistory` | 7 years | Never deleted |
| `DeliveryProof` media | 24 months (dispute window) | Object purge with audit; proof row retained |
| `CourierEarning`, `CourierPayout` | 7 years | Never deleted; reversals only |
| `DeliveryDispute` | 7 years | Never deleted; closed by status |
| `Notification` | 90 days read / 180 days unread | Hard delete by scheduled job |
| `AuditLog` | 7 years | Never deleted |

Because `User` already has an admin "delete user" path (`USER_DELETED`), that path must be changed to **block deletion** when a courier profile, company, shipment assignment, earning, or payout exists, and offer deactivation instead. Otherwise `onDelete: Restrict` will surface as a raw database error.

---

## 10. Database migration plan (Deliverable 7)

### 10.1 Why additive is not automatically safe here

The Phase 0 audit recorded that `_prisma_migrations` was previously patched by hand against Supabase. That means the recorded history may not match the live schema. Consequences:

- `prisma migrate dev` can fail with **P3009** (failed migration present) or **P3018** (migration failed to apply).
- `prisma migrate diff` may propose changes that are already applied, or miss changes applied manually.
- A shadow database may be unavailable on a restricted Supabase plan.

**No migration is proposed as safe until §10.2 has been executed and its output reviewed.**

### 10.2 Pre-flight inspection (read-only, run before writing any migration)

```bash
# 1. What Prisma believes
npx prisma migrate status

# 2. Recorded history vs live schema (script only, does not apply)
npx prisma migrate diff \
  --from-url "$DIRECT_URL" \
  --to-schema-datamodel prisma/schema.prisma \
  --script

# 3. Drift check in the other direction
npx prisma migrate diff \
  --from-schema-datamodel prisma/schema.prisma \
  --to-url "$DIRECT_URL" \
  --script
```

```sql
-- 4. Migration history and checksums
SELECT migration_name, checksum, finished_at, rolled_back_at, applied_steps_count
FROM _prisma_migrations ORDER BY started_at;

-- 5. Confirm the delivery-related objects truly do not exist
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('shipments','shipment_items','shipment_assignments',
                     'shipment_status_history','delivery_proofs','courier_profiles',
                     'courier_applications','courier_documents','delivery_companies',
                     'delivery_company_drivers','delivery_vehicles','delivery_zones',
                     'delivery_pricing_rules','courier_earnings','courier_payouts',
                     'delivery_disputes','notifications','buyer_addresses');

-- 6. Confirm enum values before extending
SELECT t.typname, e.enumlabel
FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
WHERE t.typname IN ('UserRole','DeliveryMethod','AuditAction','PayoutStatus','OrderStatus')
ORDER BY t.typname, e.enumsortorder;

-- 7. Row counts that matter for lock planning
SELECT 'orders' t, count(*) FROM orders
UNION ALL SELECT 'vendor_orders', count(*) FROM vendor_orders
UNION ALL SELECT 'order_items', count(*) FROM order_items
UNION ALL SELECT 'payouts', count(*) FROM payouts
UNION ALL SELECT 'users', count(*) FROM users;
```

Also required:

- **Take a verified backup** (Supabase dashboard backup or PITR marker) and record its timestamp/ID in the migration PR description.
- Confirm the migration will run with an account that can create types, tables, indexes, and functions.
- Confirm the direct/session connection string (not the pooled connection) is used for migrations.
- **Prisma 7 driver-adapter note:** `datasource db` declares only `provider = "postgresql"` and has **no `url`**. The `$DIRECT_URL` above is a placeholder for a value you supply in the shell from your secret store (for example `$env:DIRECT_URL` in PowerShell); Prisma never reads it from the schema. Every `migrate`/`diff` command must receive an explicit `--from-url`/`--to-url` (or `--url` for `migrate`) argument. Do **not** add a `url` to the datasource as part of this work.
- **Never paste the connection string into a committed file, a log line, or this document.**

### 10.3 Staged migration plan

This table is the **authoritative per-migration model list**. §3 and §11.2 restate it and must always agree with it.

| Stage | Models created | Enum changes | Changes to existing tables | Raw SQL | Data movement | Risk |
|---|---|---|---|---|---|---|
| **M1 — Enums and additive tables** | **13:** `BuyerAddress`, `CourierProfile`, `CourierApplication`, `CourierDocument`, `DeliveryCompany`, `DeliveryCompanyDriver`, `DeliveryVehicle`, `Shipment`, `ShipmentItem`, `ShipmentAssignment`, `ShipmentStatusHistory`, `DeliveryProof`, `Notification` | `UserRole` + `COURIER`, `DELIVERY_COMPANY`; `DeliveryMethod` + `STANDARD`, `SELLER_DELIVERY`, `STORE_PICKUP`; `AuditAction` + 40 values; 17 new enums (§4.2) | **None.** Inverse relation fields on `User`/`Vendor`/`Order`/`VendorOrder`/`OrderItem` emit no SQL. | None | None | Low |
| **M2 — Constraints Prisma cannot express** | 0 | None | None | 3 partial unique indexes (`buyer_addresses_one_default_per_user`, `shipment_assignments_one_active`, `delivery_company_drivers_one_active_company`); XOR `CHECK`s on `courier_documents` and `delivery_vehicles`; `CHECK` on `shipment_assignments (courier_id OR company_id)`; `CHECK` on `shipments (delivery_method, provider_type)`; self-approval guard; money `NOT NULL`/`CHECK`s | None | Low–medium |
| **M3 — Backfill (separate approval)** | 0 | None | **Yes** — may `UPDATE orders.delivery_method` and insert `shipments` rows for historical `VendorOrder`s | Idempotent SQL, dry-run first | Existing order data | Medium |
| **M4 — Default/behaviour switch (separate approval)** | 0 | None | **Yes** — `Order.deliveryMethod` default change | None | None | Medium |
| **M5 — Class B tables (separate approval)** | **5:** `DeliveryZone`, `DeliveryPricingRule`, `CourierEarning`, `CourierPayout`, `DeliveryDispute` | None | **None.** Only inverse relation fields are added to `User`, `Vendor`, `CourierProfile`, `DeliveryCompany`, `Shipment` — Prisma emits no SQL for an inverse side. | FK/`CHECK` for `courier_earnings.payout_id` ownership, if not expressible | None | Low–medium |

**Totals:** 18 models designed → **13 created in M1**, 0 in M2/M3/M4, **5 created in M5**.

**Dependencies.**

- M1 must run before M2 (the indexes and checks target M1 tables).
- M1 must run before M3 (a backfill needs `shipments` to exist).
- M3 must run before M4 if legacy rows are to be rewritten before new code writes new values; M4 is otherwise independent.
- **M5 depends on M1 only** (`Shipment`, `CourierProfile`, `DeliveryCompany` must exist). It does **not** depend on M2, M3, or M4.
- M5 must not be bundled into M1. Bundling would create five tables that no shipped code path uses, and would make the first migration larger than the capability it enables.

**Recommended for this approval: M1 + M2 only.** M3, M4, and M5 are proposed as separate, individually approved changes, each with its own pre-flight and verification run.

**What M1 deliberately does *not* contain.**

- No `companyId` on `shipments` (the company is linked through `shipment_assignments`).
- No `zoneId` on `shipments` (pricing rule is a string snapshot, so the Class B pricing tables stay out of M1).
- No `companyId` on `courier_payouts` (courier is the only payee, D-OWN).
- No `accountType` on `courier_applications` (company lifecycle lives on `delivery_companies`).
- No partial indexes or `CHECK` constraints (they are M2, so a failed constraint cannot make the table-creation migration partially fail).

### 10.4 Backfill requirements

| Data | Needed now? | Plan |
|---|---|---|
| Existing `Order` / `VendorOrder` / `OrderItem` rows | **No** | Untouched. Historical orders have zero shipments and continue to use the legacy status path (§6.5). |
| `Shipment` rows for past orders | **No** | Optional M3. If wanted: iterate `VendorOrder`s where the order is `PAID`/`PROCESSING`/`SHIPPED`/`DELIVERED`, create one shipment each with snapshots from `Order` + `Vendor`, status mapped from `VendorOrder.status`. Idempotent via `vendorOrderId` unique. Dry-run report first. |
| Legacy `DeliveryMethod` values | **No** | Optional M3. Mapping `PICKUP→STORE_PICKUP`, `DELIVERY→STANDARD` in a single `UPDATE … WHERE delivery_method = …`, with a count report before/after. Can be postponed indefinitely because the legacy mapping function handles reads. |
| `Payout` rows | **No** | Never touched. `CourierPayout` is a new, empty table. |
| `Notification` rows | **No** | New table; no seeding. |
| Courier profiles | **No** | Created by real registrations after release. |

**Backfill rules if M3 is ever approved.**

1. **Dry run first.** Produce a report of how many `VendorOrder` rows would receive a shipment, grouped by `VendorOrder.status`, and how many `Order` rows would have `delivery_method` rewritten. No writes until that report is reviewed.
2. **Idempotent.** Shipment creation relies on `shipments.vendor_order_id` being `UNIQUE`, so a re-run inserts nothing new. The `delivery_method` rewrite is a guarded `UPDATE … WHERE delivery_method = 'PICKUP'`, which is a no-op on the second run.
3. **No synthetic history.** A backfilled shipment is inserted with its mapped status and `created_at` = the `VendorOrder.createdAt`; **no** `ShipmentStatusHistory` rows are fabricated, because inventing an audit trail would be worse than having none.
4. **Data preservation.** No existing column is dropped, renamed, or narrowed. `orders.delivery_method` keeps its value until M3; after M3 the value is a new enum member that renders identically.
5. **Skip is always valid.** The application's `legacyDeliveryMethod()` mapping makes M3 optional forever. If M3 is never approved, nothing breaks.
6. **M4 is separate from M3.** Changing `Order.deliveryMethod`'s default is a behavioural change that must ship with the checkout write path, not before it.

### 10.5 Backward-compatibility concerns

| Change | Compatibility | Mitigation |
|---|---|---|
| `ALTER TYPE "UserRole" ADD VALUE` | Postgres cannot run this inside the same transaction that uses the new value. Prisma handles enum additions in their own step. | Do not reference `COURIER` in the same migration's data statements. Prisma 7 emits enum additions before table creation. |
| `ALTER TYPE "DeliveryMethod" ADD VALUE` | Same constraint; existing rows unaffected. | New values only written by new code. |
| `AuditAction` additions | Safe; existing rows keep their values. | — |
| New tables | Safe; nothing references them until code ships. | Feature code lands behind the phase gate. |
| New back-relations on `User`/`Vendor`/`Order`/`VendorOrder`/`OrderItem` | Prisma-only change; **no SQL emitted** for the inverse side. | Verify the generated migration contains only the expected statements. |
| Partial unique indexes | Could fail if existing data violates them. | Tables are new/empty, so failure is impossible for M1 data. `buyer_addresses` is also new. |
| `OrderStatus` | **Unchanged.** | No payment/refund risk. |
| `Payout` | **Unchanged.** | Vendor payout history and admin screens untouched. |

### 10.6 Rollback limitations and recovery

Prisma does not generate down migrations. Realistic recovery options, in order of preference:

1. **Forward fix.** Almost always correct for this change set: a wrong index or constraint is dropped and recreated in a new migration; nothing in M1/M2 destroys data.
2. **Drop the new objects.** Because M1/M2 add only new tables and enum values, `DROP TABLE` for the **13 M1 tables** returns the database to its previous shape **provided no production data has been written**. The 5 M5 tables, once created, are dropped the same way before any financial data exists; after that, dropping them destroys financial records and is not a rollback option. Reverting enum values is *not* possible without recreating the type, so treat `COURIER`, `DELIVERY_COMPANY`, and the new `DeliveryMethod` values as **permanent**.
3. **Point-in-time restore / backup restore.** Only for a catastrophic failure during M3 (backfill). This loses everything written after the backup, so it must be a last resort with an explicit decision.
4. **Mark a failed migration resolved.** `prisma migrate resolve --rolled-back <name>` after manually reverting the partial SQL. Requires the exact statements that succeeded — which is why M1 and M2 stay small.

Explicit limitations to record in the migration PR:

- Enum values cannot be removed; a rollback of the enum change means recreating the type and rewriting every dependent column.
- Once `Shipment` rows exist and earnings reference them, dropping the tables destroys financial records.
- A backup taken **before** M1 is the only guaranteed full rollback.

### 10.7 Post-migration verification checklist

- [ ] `npx prisma migrate status` reports no drift and no failed migrations.
- [ ] `npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script` prints an empty script.
- [ ] `npx prisma generate` succeeds and the generated client contains the 13 M1 models and **not** the 5 M5 models.
- [ ] Exactly 13 new tables exist; the query in §10.2 returns only those 13 of the 18 checked names.
- [ ] All three partial unique indexes exist: query `pg_indexes` for `shipment_assignments_one_active`, `buyer_addresses_one_default_per_user`, `delivery_company_drivers_one_active_company`.
- [ ] Every M2 `CHECK` exists and rejects its invalid case (test in a transaction that is rolled back): document XOR, vehicle XOR, assignment target (`courier_id` or `company_id`), delivery-method/provider-type pairing.
- [ ] `shipments` has **no** `company_id` and `courier_payouts` does not exist yet — proving the redundancy fixes landed.
- [ ] Enum values present and ordered as expected (`pg_enum` query), including `READY_FOR_PICKUP` in `ShipmentStatus`.
- [ ] Existing regression suites pass unchanged: `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`.
- [ ] A smoke test places an order and confirms the previous order/payment flow is byte-identical in behaviour.
- [ ] A vendor payout can still be created and marked paid.
- [ ] For M5: the same checks pass for the 5 new tables, and `prisma migrate diff` is still empty afterwards.

---

## 11. Final review document (Deliverable 8)

### 11.1 Executive summary

The delivery system can be added **without altering a single existing column or enum value**. The existing order spine (`Order` → `VendorOrder` → `OrderItem`) already provides the correct granularity for one shipment per seller, and the existing `Vendor`, `User`, `AuditLog`, and `StorageAdapter` cover seller pickup data, identities, auditing, and file storage.

Eighteen models are designed; **13 are created in the first migration (M1)** and 5 are created later in **M5** with its own approval. Three enums are extended additively (`UserRole`, `DeliveryMethod`, `AuditAction` — 40 new audit values) and **17 new enums** are introduced. `OrderStatus`, `Payout`, `Payment`, `Refund`, and `CommissionLedger` are untouched, which is what keeps the payment and seller-payout workflows safe.

The three design decisions most worth your attention are:

1. **Shipment state is separate from order state.** `ShipmentStatus` carries the twelve delivery stages; `Order.status` remains the coarse payment-compatible view derived by an "all siblings" rule. This avoids rewriting every `OrderStatus` map and avoids letting delivery states leak into payment logic.
2. **Courier money is a separate ledger with exactly one payee.** `CourierEarning` (unique per shipment) and `CourierPayout` (manual Admin workflow) never mix with `Payout` or `CommissionLedger`. The courier is the only payee; a delivery company is context, not a second payee (**D-OWN**, requires your approval).
3. **One owner per relationship.** A shipment does not carry a company FK; the company is attached through the assignment, so there is no redundant ownership column that can disagree with itself.

**Still requires your explicit approval:** the courier-vs-company payee model (**D-OWN**), the company application model (**D-APP**), and the migration scope (**M1 + M2** only). See the final section.

### 11.2 Proposed model list, fields and relationships (consolidated)

Class **A** = created in M1 (13 models). Class **B** = created in M5 (5 models). No model is created in M2/M3/M4.

| Model | Class / Migration | PK | FKs (onDelete) | Key required fields | Key nullable fields |
|---|---|---|---|---|---|
| `BuyerAddress` | A / M1 | `id` | `userId→users` (Cascade) | recipientName, contactPhone, addressLine1, city, region, countryCode, isDefault | addressLine2, district, ward, postalCode, lat, lng, deletedAt |
| `CourierProfile` | A / M1 | `id` | `userId→users` (Restrict, unique) | legalName, phone, region, district, status, availability | dateOfBirth, residentialAddress, experienceNote, location fields, lifecycle stamps |
| `CourierApplication` | A / M1 | `id` | `courierId→courier_profiles` (Restrict); `reviewedById→users` (SetNull) | courierId, status, resubmissionCount | submittedAt, reviewedAt, reviewNote, rejectionReason |
| `CourierDocument` | A / M1 | `id` | `courierApplicationId` **XOR** `companyId` (Restrict); `reviewedById→users` (SetNull) | type, storageKey, contentType, byteSize, contentHash, status | reviewNote, reviewedAt, expiresAt, deletedAt |
| `DeliveryCompany` | A / M1 | `id` | `userId→users` (Restrict, unique); `reviewedById→users` (SetNull) | name, slug, registrationNumber, phone, email, addressLine1, city, region, countryCode, status | description, addressLine2, district, review fields |
| `DeliveryCompanyDriver` | A / M1 | `id` | `companyId→delivery_companies` (Restrict); `courierId→courier_profiles` (Restrict); `invitedById→users` (SetNull) | companyId, courierId, status, invitedAt | acceptedAt, suspendedAt, removedAt |
| `DeliveryVehicle` | A / M1 | `id` | `courierId` **XOR** `companyId` (Restrict) | type, countryCode, active | make, model, plateNumber, photoKey, registrationKey, insuranceExpiresAt |
| `Shipment` | A / M1 | `id` | `orderId→orders`; `vendorOrderId→vendor_orders` (**unique**); `vendorId→vendors`; `vehicleId→delivery_vehicles` (SetNull). **No `companyId`, no `zoneId`.** | shipmentNumber, orderId, vendorOrderId, vendorId, status, providerType, deliveryMethod, currency, deliveryFee, pickup snapshots, dropoff snapshots, packageCount, failureCount | trackingNumber, weightGrams, pricingRuleKey, failureReason/Note, milestone stamps, optional address parts |
| `ShipmentItem` | A / M1 | `id` | `shipmentId→shipments` (Cascade); `orderItemId→order_items` (Restrict) | shipmentId, orderItemId, quantity | — |
| `ShipmentAssignment` | A / M1 | `id` | `shipmentId→shipments` (Restrict); `courierId→courier_profiles` (Restrict, **nullable**); `companyId→delivery_companies` (Restrict, **nullable**); `assignedById→users` (SetNull) | shipmentId, status, isActive; **at least one** of courierId/companyId by CHECK | courierId, companyId, note, expiresAt, accepted/declined/completed stamps |
| `ShipmentStatusHistory` | A / M1 | `id` | `shipmentId→shipments` (Restrict); `actorId→users` (SetNull) | shipmentId, toStatus, createdAt | fromStatus, attemptNumber, failureReason, actorRole, note, lat, lng |
| `DeliveryProof` | A / M1 | `id` | `shipmentId→shipments` (Restrict); `capturedById→users` (SetNull) | shipmentId, type, attempt, capturedAt | otpHash/expiry/attempts, recipientName, photoKey, signatureKey, lat/lng, notes |
| `Notification` | A / M1 | `id` | `userId→users` (Cascade) | userId, type, titleKey, bodyKey | data, readAt |
| `DeliveryZone` | B / M5 | `id` | — | code, name, countryCode, region, currency, baseFee, perKmFee, minFee, active | district, ward, maxDistanceKm |
| `DeliveryPricingRule` | B / M5 | `id` | `zoneId→delivery_zones` (Restrict); `vendorId→vendors` (Restrict); `createdById→users` (SetNull) | key, type, priority, currency, effectiveFrom, active | zoneId, vendorId, fee columns, weight cap, effectiveTo, note |
| `CourierEarning` | B / M5 | `id` | `courierId→courier_profiles`; `shipmentId→shipments` (**unique**); `payoutId→courier_payouts`; `companyId→delivery_companies` (context only) — all Restrict | courierId, shipmentId, currency, gross/commission/adjustment/net, status, entryKey | companyId, payoutId, reversedAt, reversalReason |
| `CourierPayout` | B / M5 | `id` | `courierId→courier_profiles` (Restrict); `createdById`/`approvedById→users` (SetNull). **No `companyId`.** | courierId, status, amount, currency, periodStart, periodEnd, requestedAt | paymentMethod, reference, note, lifecycle stamps, failureMessage |
| `DeliveryDispute` | B / M5 | `id` | `shipmentId→shipments` (Restrict); `raisedById`/`resolvedById→users` (SetNull) | shipmentId, againstParty, description, status | reason, resolution, raisedByRole, resolvedAt |

### 11.3 Indexes and uniqueness rules (consolidated)

| Model | Unique | Non-unique indexes | Enforced by |
|---|---|---|---|
| `BuyerAddress` | — | `(user_id, deleted_at)`, `(user_id, is_default)` | partial unique **[raw SQL]** one default per user |
| `CourierProfile` | `user_id` | `(status, availability)`, `(region, district)` | — |
| `CourierApplication` | — | `(status, created_at)`, `(courier_id, created_at)`, `(reviewed_by_id)` | self-approval check |
| `CourierDocument` | `storage_key` | `(courier_application_id, type)`, `(company_id, type)`, `(status, uploaded_at)` | XOR CHECK |
| `DeliveryCompany` | `user_id`, `slug`, `registration_number` | `(status, created_at)`, `(region, status)` | — |
| `DeliveryCompanyDriver` | `(company_id, courier_id)` | `(courier_id, status)`, `(company_id, status)` | partial unique **[raw SQL]** one active company per courier |
| `DeliveryVehicle` | `(country_code, plate_number)` | `(courier_id, active)`, `(company_id, active)` | XOR CHECK |
| `Shipment` | `shipment_number`, `tracking_number`, **`vendor_order_id`** | `(order_id)`, `(vendor_id, status)`, `(status, created_at)`, `(provider_type, status)` | one shipment per vendor order |
| `ShipmentItem` | `(shipment_id, order_item_id)` | `(order_item_id)` | quantity sum check in service |
| `ShipmentAssignment` | — | `(shipment_id, is_active)`, `(courier_id, status)`, `(courier_id, created_at)`, `(company_id, status)` | partial unique **[raw SQL]** one active per shipment |
| `ShipmentStatusHistory` | — | `(shipment_id, created_at)`, `(to_status, created_at)` | append-only |
| `DeliveryProof` | `(shipment_id, type, attempt)` | `(shipment_id, captured_at)` | — |
| `Notification` | — | `(user_id, read_at, created_at)`, `(user_id, type)` | — |
| `DeliveryZone` | `code` | `(country_code, region, district, active)`, `(active)` | — |
| `DeliveryPricingRule` | `key` | `(active, type, priority)`, `(effective_from, effective_to)`, `(zone_id)`, `(vendor_id)` | — |
| `CourierEarning` | **`shipment_id`**, `entry_key` | `(courier_id, status, earned_at)`, `(payout_id)`, `(company_id, status)` | one earning per shipment |
| `CourierPayout` | `reference` | `(courier_id, status)`, `(status, created_at)`, `(period_start, period_end)` | amount = Σ net check at approval |
| `DeliveryDispute` | — | `(shipment_id)`, `(status, created_at)`, `(against_party, status)` | — |

**Index audit notes.**

- Every non-unique index above is justified by a query in §7 or §9: courier task list (`courier_id, status`), company task list (`company_id, status`), admin dispatch queue (`status, created_at`), buyer tracking (`shipment_id, created_at`), payout batch selection (`courier_id, status`), and notification badge (`user_id, read_at`).
- No index is duplicated. `shipment_assignments` has both `(shipment_id, is_active)` and the partial unique on `shipment_id WHERE is_active`; the partial unique enforces the rule and the composite serves the read, so both are retained deliberately.
- No index exists on `shipments.company_id` or `courier_payouts.company_id`, because those columns do not exist.
- `Shipment.pricingRuleKey` is intentionally **not** indexed: it is an audit string, never a lookup key. Reporting groups by `currency`/`status`, not by rule key.
- `DeliveryProof` uniqueness `(shipment_id, type, attempt)` is what makes a retry's OTP or photo independent of the previous attempt.

### 11.4 Enum definitions

See §4 for the complete blocks. Summary:

| Enum | Change | Values |
|---|---|---|
| `UserRole` | **extend** | + `COURIER`, `DELIVERY_COMPANY` |
| `DeliveryMethod` | **extend** | + `STANDARD`, `SELLER_DELIVERY`, `STORE_PICKUP` (legacy `PICKUP`/`DELIVERY` kept) |
| `AuditAction` | **extend** | 40 delivery/courier values |
| `CourierAccountStatus` | new | PENDING, APPROVED, REJECTED, SUSPENDED, DEACTIVATED |
| `CourierApplicationStatus` | new | DRAFT, PENDING_REVIEW, UNDER_REVIEW, APPROVED, REJECTED, RESUBMISSION_REQUIRED, SUSPENDED, DEACTIVATED |
| `CourierAvailability` | new | OFFLINE, ONLINE, ON_DELIVERY |
| `CompanyDriverStatus` | new | INVITED, ACTIVE, SUSPENDED, REMOVED |
| `VehicleType` | new | BICYCLE, MOTORCYCLE, CAR, VAN, TRUCK, OTHER |
| `DeliveryProviderType` | new | SUPPLYHUB_COURIER, SELLER, EXTERNAL_COMPANY |
| `ShipmentStatus` | new | PENDING, READY_FOR_PICKUP, ASSIGNED, ACCEPTED, ARRIVED_AT_PICKUP, PICKED_UP, IN_TRANSIT, OUT_FOR_DELIVERY, DELIVERED, FAILED, RETURNED, CANCELLED |
| `ShipmentAssignmentStatus` | new | PENDING, ACCEPTED, DECLINED, EXPIRED, CANCELLED, COMPLETED |
| `DeliveryDocumentType` | new | 12 document kinds |
| `DeliveryDocumentStatus` | new | PENDING, APPROVED, REJECTED, RESUBMISSION_REQUIRED, EXPIRED |
| `DeliveryProofType` | new | OTP, PHOTO, RECIPIENT_CONFIRMATION, SIGNATURE |
| `DeliveryFailureReason` | new | 10 reasons |
| `DeliveryPricingType` | new | FLAT, ZONE, DISTANCE, WEIGHT, SELLER_SPECIFIC, FREE |
| `CourierEarningStatus` | new | PENDING, AVAILABLE, PAID, REVERSED |
| `CourierPayoutStatus` | new | PENDING, APPROVED, PROCESSING, PAID, FAILED, REJECTED, CANCELLED, RECONCILED |
| `DeliveryDisputeStatus` | new | OPEN, UNDER_REVIEW, AWAITING_EVIDENCE, RESOLVED, REJECTED, CLOSED |
| `DeliveryDisputeParty` | new | BUYER, SELLER, COURIER, DELIVERY_COMPANY, PLATFORM |
| `OrderStatus` | **unchanged** | — |
| `PayoutStatus` | **unchanged** | — |

### 11.5 Existing model integration summary

- `User` gains **11 inverse relations in M1** (`courierProfile`, `deliveryCompany`, `buyerAddresses`, `reviewedCourierApplications`, `reviewedCourierDocuments`, `reviewedDeliveryCompanies`, `invitedCompanyDrivers`, `shipmentAssignments`, `shipmentStatusEvents`, `deliveryProofs`, `notifications`) and **5 more in M5** (`deliveryPricingRules`, `createdCourierPayouts`, `approvedCourierPayouts`, `raisedDisputes`, `resolvedDisputes`); **no columns change**. Roles `COURIER`/`DELIVERY_COMPANY` added to the enum.
- `Vendor` gains `shipments` (M1) and `deliveryPricingRules` (M5) inverse relations; **no columns change**.
- `Order` gains `shipments` (M1); **no columns change**.
- `VendorOrder` gains `shipment` (M1); **no columns change**.
- `OrderItem` gains `shipmentItems` (M1); **no columns change**.
- `CourierProfile` gains `earnings` (M5 only), `DeliveryCompany` gains `earnings` (M5 only), `Shipment` gains `earnings` and `disputes` (M5 only). These inverse fields are **absent from the M1 snapshot**, because their owning tables do not exist until M5.
- `Payment`, `Refund`, `CommissionLedger`, `CommissionRule`, `Payout`, `AccountToken`, `AuditLog`: **unchanged structurally**; `AuditLog` gains enum values only.
- Parent `Order.status` derivation is defined in §6.5 and preserves webhook-driven `PAID`, all-siblings `DELIVERED`, and "failure never auto-cancels".

**Net effect on existing tables: zero new columns, zero altered columns, zero dropped columns, zero new constraints.** Only enum values and Prisma-level inverse fields are added, and inverse fields emit no SQL.

### 11.6 Security and integrity constraints summary

Mandatory, non-negotiable at implementation time:

1. Delivery documents and proof media live in private namespaces, served only via an authorized route, with `no-store`.
2. Magic-byte + allowlist validation; extension derived server-side; size and dimension caps.
3. NIDA numbers are hashed/encrypted, never logged, never returned to non-owners.
4. One active assignment per shipment, enforced by a partial unique index.
5. Accept/decline/reassign are atomic conditional writes inside transactions.
6. Courier eligibility requires `user.status = ACTIVE`, `courier.status = APPROVED`, `availability ≠ OFFLINE`, and (for company work) `driver.status = ACTIVE` with `company.status = APPROVED`.
7. Courier location is written only with recorded consent and only during active deliveries.
8. OTPs are hashed, short-lived, attempt-limited, and never logged.
9. Every delivery, document, and financial mutation writes an `AuditLog` entry.
10. PWA and HTTP caches must never store authenticated shipment, document, or proof responses.
11. Financial amounts are computed server-side from persisted rows; no client-submitted totals are ever trusted.
12. Hard deletion is blocked for users with delivery or financial history; deactivation is used instead.
13. **Assignment authorization is server-derived.** `companyId` and `courierId` are never taken from a request body; a driver must hold an `ACTIVE` `DeliveryCompanyDriver` link to the company on the assignment, and that company must be `APPROVED`.
14. **Suspension is immediate and explicit.** Suspending a courier or company blocks every new assignment at the guard, cancels `PENDING` offers, and requires an Admin to reassign or cancel an `ACCEPTED` assignment with an audit entry — never a silent status flip that strands a shipment.
15. **Ledger integrity.** `CourierEarning.shipmentId` is `UNIQUE`; an earning is created only inside the `DELIVERED` transaction; earnings are immutable except for status/reversal; and no balance is cached anywhere, so a reporting bug cannot fabricate money.
16. **Duplicate-payout prevention is layered.** One earning per shipment, one payout per earning (`payoutId`), payee identity checked at attach time, amount recomputed and compared at approval, and `PAID` irreversible in place.
17. **Manual payout evidence.** A payout cannot reach `PAID` without an external `reference` or an explicit Admin confirmation note, and the transition writes `COURIER_PAYOUT_PAID` to `AuditLog` with amount and currency.
18. **Historical delivery fees are immutable.** `Shipment.deliveryFee` and `pricingRuleKey` are written once from the server quote; no pricing-rule or zone edit can retroactively change a past earning.
19. **Document review is audited.** Every document upload, review decision, and Admin document access writes `AuditLog`; OCR or automated checks, where present, are **assistive only** and never constitute proof of authenticity.

### 11.7 Decision matrix (Q1–Q15)

Each question is placed in exactly one category:

- **R — Requirement-supported.** Derived from the README or from a decision you already approved. The document adopts it; you can still override it, but doing so changes a stated requirement.
- **T — Recommended technical decision.** A safe engineering default with no business-policy content. Adopted unless you object; reversible without data loss.
- **A — Requires your explicit approval.** Business, legal, financial, or scope policy. **Not assumed.** Implementation must not proceed on these.
- **D — Deferred.** Out of scope for M1/M5; recorded so it is not forgotten.

| # | Question | Category | Decision / recommendation | Decision ID |
|---|---|---|---|---|
| **Q1** | Can one person be both a buyer and a courier (multi-role `User.role`)? | **A** | **Single role for now.** Multi-role requires a `UserRole[]` migration and rewriting every guard, `canCheckout`, and `Record<UserRole, …>` map. Adding `COURIER`/`DELIVERY_COMPANY` as single values is already a breaking change to those maps; making roles an array doubles it. | — |
| **Q2** | Does courier self-registration create the `User` immediately or only after approval? | **R** | **Immediately**, with `status = PENDING`. The README requires the applicant to log in and check application status, which is impossible without a user row. | — |
| **Q3** | Can a courier be an `ACTIVE` driver for more than one company at once? | **T** | **No.** The partial unique index allows one active company; history is retained on removal. Two simultaneous employers make assignment authorization and payout attribution ambiguous. | — |
| **Q4** | How is the NIDA **number** stored? | **T** | **Keyed hash + last four digits.** A recoverable value would need an encrypted column and a key from `getServerEnv()`; it is not required to operate deliveries. | — |
| **Q5** | Weight-based pricing needs product weight, which does not exist (`Product.dimensions` is free text). | **D** | **Defer `WEIGHT` rules.** Ship `FLAT`/`ZONE`/`DISTANCE`; add numeric weight to `Product` in a separate, approved change. `DeliveryPricingRule` already carries a weight cap column, so no schema rewrite is needed later. | — |
| **Q6** | Does a `STORE_PICKUP` order create a shipment record? | **R** | **Yes** — `providerType = SELLER`, `deliveryFee = 0`, `DELIVERED` on collection. One shipment per `VendorOrder` is an approved decision, and skipping pickup orders would break parent-order aggregation. | — |
| **Q7** | Is `deliveryFee` an allocation of `Order.shippingTotal`, or a new charge? | **R** | **Allocation only.** The buyer is charged once at checkout; shipment fees must sum to `shippingTotal`. A second charge would double-bill the buyer. | — |
| **Q8** | `shipmentNumber` / `trackingNumber` format? | **T** | `SHP-<YYYY>-<6-digit sequence>` and a random 12-character tracking code. Purely cosmetic; change it if you have an existing convention. | — |
| **Q9** | Composite-FK hardening on `(vendorOrderId, orderId)`? | **T** | **Rejected — do not add it.** Prisma cannot express it without a redundant unique index and a duplicated column, and the invariant is already enforced by deriving `orderId` from the loaded `VendorOrder` inside a transaction. Documented in §6.3. | **D-FK** |
| **Q10** | OTP delivery channel? | **T** | **Email**, using the existing transport. No SMS provider is configured and none is being introduced. | — |
| **Q11** | Document and proof retention periods? | **A** | Proposed: **7 years** for identity/business documents and financial records, **24 months** for proof media. This is a legal-policy choice; confirm against your jurisdiction and counsel. | — |
| **Q12** | Is company registration owned by `DeliveryCompany` (Option A), or by a `CourierApplication` with a `COMPANY` type (Option B)? | **A** | **Option A recommended.** Mirrors the existing `Vendor` review pattern, needs no polymorphic owner, and removes the unused `CourierAccountType` enum. Option B is additive if you prefer it. Full comparison in §7.6. | **D-APP** |
| **Q13** | For company-assigned deliveries, who is paid, and who may see the earnings? | **A** | **The courier is the only payee; the company gets read-only visibility.** This is the double-payment control. Paying the company instead, or splitting, needs a different ledger and a settlement process that does not exist. Full comparison in §8.2. | **D-OWN** |
| **Q14** | Can a `DeliveryDispute` trigger a refund automatically? | **R** | **No.** Refunds stay manual through the existing `Refund` flow; the dispute records the decision only. Automatic refunds would bypass the current admin refund controls. | — |
| **Q15** | Approve M1 + M2 only, or also M3 (backfill), M4 (default switch), M5 (Class B tables)? | **A** | **M1 + M2 only now.** M3, M4, and M5 are separate approvals, each with its own pre-flight, verification, and rollback note. | — |

**Summary of what is *not* decided by this document:** Q1, Q11, Q12, Q13, Q15. Everything else is either a stated requirement or a reversible technical default. The five open items are restated in the final section.

### 11.8 Recommended implementation sequence

| Step | Scope | Models/enums | Gate |
|---|---|---|---|
| **S0** | Approve this document | — | **Your explicit approval** |
| **S1** | Migration **M1**: enums + 13 tables + FKs + plain indexes | 13 Class A models | `migrate status` clean, `typecheck`/`test`/`build` green |
| **S2** | Migration **M2**: partial unique indexes, XOR checks, assignment-target check, delivery-method check, self-approval guard | — | constraint tests pass |
| **S3** | Auth: roles, session claims, guards, sign-in destination, i18n scaffolding | `UserRole` | courier can register, log in, see PENDING state |
| **S4** | Courier & company registration + documents + admin review | `CourierProfile`, `CourierApplication`, `CourierDocument`, `DeliveryCompany`, `DeliveryCompanyDriver`, `DeliveryVehicle` | application can be submitted, reviewed, approved, suspended |
| **S5** | Checkout + shipment creation (one per `VendorOrder`, snapshots, fee allocation) | `Shipment`, `ShipmentItem`, `BuyerAddress` | multi-vendor order produces N independent shipments |
| **S6** | Seller fulfillment (prepare, ready, handover, seller delivery) | `Shipment`, `ShipmentStatusHistory` | seller can move only their own shipments |
| **S7** | Admin delivery operations (assign, reassign, monitor) | `ShipmentAssignment` | one active assignment enforced under concurrency |
| **S8** | Courier operations + proof of delivery | `DeliveryProof` | status graph enforced; proof private |
| **S9** | Buyer tracking + notifications | `Notification` | real data only; demo path retired |
| **S10** | Zones + pricing rules | `DeliveryZone`, `DeliveryPricingRule` | **M5 approved and applied first**; server quote replaces client constants |
| **S11** | Earnings + manual courier payouts | `CourierEarning`, `CourierPayout` | **M5 approved and applied first**; D-OWN decided; one earning per shipment; payout totals recomputed |
| **S12** | Failures, returns, disputes, reports | `DeliveryDispute` | **M5 approved and applied first**; no automatic financial penalties |

Each step: i18n keys in all five locales, tests, then a stop for review. No step may begin before the previous one is approved.

**Migration gates in this sequence.** S1 = M1, S2 = M2, S10–S12 = M5. M3 (backfill) and M4 (default switch) are **not** on this sequence at all; they are optional, separately approved changes that can be slotted between S6 and S7 if you ever want historical orders to appear in delivery reporting.

### 11.9 Approval checklist

Approve **S1 + S2** (schema only) by confirming:

- [ ] The **13 M1 models** in §11.2 (Class A), their fields, keys, and deletion behaviour in §5 are correct.
- [ ] The **5 M5 models** (Class B) are accepted as designed-but-deferred, to be created only under a separate approval.
- [ ] The enum set in §4 is correct (`CourierAccountType` removed), and legacy `DeliveryMethod` values are retained.
- [ ] `OrderStatus` and `Payout` stay untouched, with parent status derived per §6.5.
- [ ] One shipment per `VendorOrder` via `Shipment.vendorOrderId @unique`.
- [ ] `CourierEarning.shipmentId @unique` as the duplicate-earning guard.
- [ ] `CourierPayout` is separate from `Payout`, courier-only payee (D-OWN), manual-only, with evidence required before `PAID`.
- [ ] `DeliveryCompany` links to work through `ShipmentAssignment.companyId` only; `Shipment` has no `companyId`.
- [ ] The three partial unique indexes and the M2 `CHECK` constraints are acceptable.
- [ ] Answers to Q1–Q15, specifically the five **A**-category items (Q1, Q11, Q12, Q13, Q15).

**What approval does *not* cover:** creating the migration files, editing `prisma/schema.prisma`, running any migration, M3 backfill, M4 default/behaviour switch, M5 Class B tables, or any UI/API work.

---

## 12. Read-only confirmation

| Restriction | Status |
|---|---|
| Edit `prisma/schema.prisma` | Not done |
| Create migration files | Not done |
| Execute Prisma migration commands | Not done |
| Execute SQL against the database | Not done |
| Modify source code | Not done |
| Install dependencies | Not done |
| Modify authentication/authorization | Not done |
| Delete, rename, or overwrite existing files | Not done |
| Commit or push | Not done |
| Deploy | Not done |
| Modify `docs/delivery/DATABASE_SCHEMA_PROPOSAL.md` | **Yes — the only file changed, by revision 2 and the revision 3 verification pass** |

**This proposal is complete and awaits your explicit approval before any schema change or migration is implemented.**

---

## 13. Revision history

| Rev | Date | Scope | Corrections |
|---|---|---|---|
| 1 | 2026-11-29 | Initial proposal | 18 models, enums, security, M1–M4 plan, Q1–Q15. |
| 2 | 2026-11-30 | Correction pass (documentation only) | Six architectural fixes; full relation audit; security, financial, migration and decision-matrix strengthening. |
| 3 | 2026-11-30 | Verification pass (documentation only) | Re-read the canonical file in full and re-verified every item in the validation checklist against the actual file contents. The file was already in the corrected state from revision 2; no substantive correction was missing. One cosmetic merge applied: the duplicated `DeliveryCompany` header row in §6.2 was collapsed into a single row with all five of its relations. No model, enum, migration, or decision content was changed by this pass. |

### 13.1 What changed in revision 2

1. **`DeliveryCompany.shipments` removed.** `Shipment` has no `companyId`, and the inverse field had no relation to pair with. A company is linked to a shipment **only** through `ShipmentAssignment.companyId`. §3, §5.5, §5.10, §6.2, §11.2.
2. **`ShipmentAssignment.companyId` given a real relation.** Added `company DeliveryCompany? @relation(...)`, made `courierId` nullable so a company-targeted offer is representable, and added the raw-SQL `CHECK (courier_id IS NOT NULL OR company_id IS NOT NULL)`. Three valid shapes are documented: individual courier, company offer, company driver. §5.10, §7.6, §9.5.
3. **Courier earning/payout ownership fixed (D-OWN).** `CourierPayout.companyId` removed; the courier is the only payee; `CourierEarning.companyId` is context only; a payout transition table and seven layered double-payment guards were added. §8.1–§8.5.
4. **M1/M2 model-count contradiction resolved.** M1 creates **13** tables, M2 **0**, M3/M4 **0**, M5 **5**. §3, §10.3, §11.1, §11.2, §11.8, §11.9 now all state the same numbers.
5. **Shipment lifecycle defined.** Added `READY_FOR_PICKUP` to `ShipmentStatus`; wrote a 29-row transition table with authorized actors, a retry model that reuses the same shipment, per-attempt recording (`attemptNumber`, `failureReason`), a return process, and parent-order isolation. §4.2, §5.19.
6. **`CourierApplication.accountType` removed.** Company review lives on `DeliveryCompany` (Option A, D-APP); `CourierAccountType` was deleted. §3, §4.2, §5.3, §7.6.
7. **Relation audit.** Added explicit `onDelete`/`onUpdate` behaviour, nullable/required justification, and index justification for all 18 models; removed `Shipment.zoneId` in favour of the `pricingRuleKey` string snapshot so the Class B pricing tables stay out of M1; documented the rejected composite `(vendorOrderId, orderId)` FK. §6.2, §6.3, §11.2, §11.3.
8. **Security and financial sections strengthened.** Added assignment authorization, suspension semantics, ledger integrity, duplicate-payout prevention, manual payout evidence, historical fee preservation, and an explicit "OCR is assistive, not proof of authenticity" statement. §9, §11.6.
9. **Migration plan strengthened.** Per-migration model/enum/raw-SQL/existing-table-change columns, dependency graph, backfill rules, rollback limits, verification checklist, and Prisma 7 driver-adapter URL handling. §10.
10. **Decision matrix recategorised** into requirement-supported, recommended technical, requires-approval, and deferred; Q9 and Q12 corrected to match the actual design; five open items isolated. §11.7 and the final section.

### 13.2 Verification pass (revision 3)

A subsequent instruction asked to verify that the canonical file actually contained the revision 2 corrections, because the report and the file were suspected of disagreeing. The full document was re-read and every item in the validation checklist was checked against the file on disk:

1. M1 contains exactly 13 models — **pass** (§3, §10.3, §11.2 agree).
2. M5 contains exactly five models — **pass**.
3. M2, M3, M4 create no models — **pass**.
4. No obsolete `CourierAccountType` definition remains (only "removed" explanatory mentions) — **pass**.
5. `CourierApplication.accountType` is not defined — **pass**.
6. `ShipmentAssignment.companyId` has a valid Prisma relation — **pass**.
7. `ShipmentAssignment.courierId` has the intended (nullable) nullability — **pass**.
8. No invalid `DeliveryCompany.shipments` relation remains — **pass**.
9. `Shipment` has no direct `zoneId` relation — **pass**.
10. No obsolete composite-FK recommendation remains — **pass** (rejected under D-FK).
11. Shipment status machine and retry logic are consistent — **pass**.
12. Courier payout ownership is consistent throughout — **pass**.
13. All Prisma relation pairs are valid in the proposal — **pass**.
14. All migration descriptions match the model definitions — **pass**.
15. All remaining approval decisions are clearly marked — **pass**.

**Why the report and the file appeared to disagree.** The revision 2 corrections were in fact saved to the canonical file (`docs/delivery/DATABASE_SCHEMA_PROPOSAL.md`, 183,859 bytes, last written 2026-11-30). The discrepancy came from reviewing a stale copy of the document: every section the review claimed was "still old" (`§10.3` creating 18 tables, `CourierAccountType` in `§4.2`, required `courierId` in `§5.10`, `zoneId` in `§5.8`, `DeliveryZone.shipments` in `§5.13`, composite FK presented as optional hardening in `§6.3`) is already in the corrected state on disk. No model, enum, migration, or decision content was missing.

**What this pass changed.** Only one cosmetic edit: the duplicated `DeliveryCompany` header row in §6.2 was collapsed into a single row listing all five of its relations. No substantive content was added or removed.

**No implementation has been performed.** This document remains a proposal awaiting explicit approval. `prisma/schema.prisma` was not modified, no migration or SQL was executed, no source code or other documentation was modified, and no commit, push, or deployment occurred.

---

## Remaining Decisions Requiring User Approval

These are **not decided** by this document and must not be treated as approved. Implementation of the affected areas must not begin until you answer them.

| ID | Decision | Why it is not resolved here | Recommended option | Consequence if you choose differently |
|---|---|---|---|---|
| **D-OWN** (Q13) | For company-assigned deliveries, who is the payee: the courier, the company, or a split? | The README says companies can be assigned shipments and couriers earn for deliveries, but never states who the platform pays. This is commercial policy, not a schema fact. | **Courier is the only payee; company is read-only context.** | Model B/C needs a payee discriminator, an optional `CourierPayout.companyId`, a company settlement record, and a cross-payee uniqueness guard. `CourierEarning`/`CourierPayout` are M5, so **M1 is unaffected**; the change lands before M5. |
| **D-APP** (Q12) | Company registration: lifecycle on `DeliveryCompany` (Option A) or a `COMPANY` row in `CourierApplication` (Option B)? | Both are coherent; the README describes two different registration forms but not the review-table shape. | **Option A** — mirrors the existing `Vendor` review pattern and needs no polymorphic owner. | Option B re-adds an owner discriminator plus a nullable `courierId`, a `companyId` unique FK, and a CHECK that exactly one owner is set — and a second document-owner path. Additive, but it must be designed before M1 because `CourierApplication` is an M1 table. |
| **D-MIG** (Q15) | Approve **M1 + M2 only**, or also M3 (backfill), M4 (default switch), M5 (Class B tables)? | M3 rewrites existing order rows, M4 changes runtime behaviour, M5 creates financial tables. None is implied by approving the design. | **M1 + M2 now**; M3, M4, M5 as separate approvals. | Approving all phases at once removes the staged rollback and makes a failed migration much harder to recover from. |
| **D-ROLE** (Q1) | Single-role `User.role`, or multi-role (`UserRole[]`)? | Adding `COURIER`/`DELIVERY_COMPANY` as single values already breaks every exhaustive `Record<UserRole, …>` map. Making roles an array is a much larger auth change. | **Single role.** | Multi-role requires a join table or array column, session-claim changes, and a rewrite of `canCheckout`, `getPostSignInDestination`, and every guard. |
| **D-RET** (Q11) | Document and proof retention periods. | Legal policy; the README does not specify durations. | **7 years** for identity/business/financial records, **24 months** for proof media. | Shorter retention risks compliance exposure; longer retention increases storage cost and privacy exposure. |

**Deferred (not blocked, not scheduled):** weight-based pricing (`DeliveryPricingType.WEIGHT`) until `Product` has a numeric weight; courier location ping history; notification preferences.

**Explicit statement:** this document correction authorises **no implementation**. It does not authorise editing `prisma/schema.prisma`, generating or running a migration, executing SQL, backfilling, switching defaults, or writing application code. Any of those requires a separate, explicit instruction.






