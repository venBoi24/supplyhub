# SUPPLYHUB --- DELIVERY MANAGEMENT IMPLEMENTATION MASTER PLAN

## Revised 8-Phase Roadmap, Account Rules, Database Safety, Local Testing and Approval Gate

**For:** Qoder\
**Project:** SupplyHub\
**Scope:** Buyer, Seller, Independent Delivery Person only\
**Required final state:** Complete the approved implementation, run
local tests, leave the local server running for user verification, then
stop and wait for explicit approval.

------------------------------------------------------------------------

# 1. PROJECT SCOPE AND EXISTING ACCOUNTS

SupplyHub is an existing multi-vendor marketplace. Work in the existing
repository and architecture. Do not rebuild the marketplace or modify
unrelated features.

## 1.1 Only three parties are in scope

1.  **Buyer:** places an order, selects fulfilment, tracks the parcel,
    receives it, and provides the final completion OTP.
2.  **Seller:** receives and prepares the order, sees the assigned
    independent courier, confirms physical handover, and monitors
    delivery progress.
3.  **Independent Delivery Person:** an external courier who registers
    independently, completes verification and approval, goes online,
    receives automatic offers, accepts a job, collects the parcel,
    delivers it, collects the delivery fee directly from the Buyer, and
    completes the delivery.

**Seller-Managed Drivers are completely out of scope for this
implementation.** Do not build or extend their workflow, include them in
matching, show them at checkout, or use them for testing. Do not delete
unrelated legacy code or data just because it refers to Seller-Managed
Drivers; inspect dependencies and preserve unrelated functionality.

## 1.2 Accounts that must be reused

The user has confirmed: - An existing Seller account is available. Reuse
it. - The existing Independent Delivery Person is **George
(`george@gmail.com`)**. Reuse this account. - Qoder may create **Buyer
test account(s) only**, and only in an isolated local/test environment.

Strictly prohibited: - Creating another Seller account. - Creating
another Independent Delivery Person account. - Duplicating, deleting,
resetting, recreating, demoting, promoting, or replacing George's
account or related profile, application, verification documents,
vehicle, service areas, or identity. - Modifying the existing Seller
account or business data to simplify testing. - Changing George's
approval/verification status to force a test to pass.

Before testing, inspect the existing Seller and George records
read-only. Verify role and related profile records, not email alone. If
George's actual eligibility prevents a test, report the blocker. Do not
alter his real status. Use an isolated test fixture only if it is
genuinely separate and does not impersonate or overwrite his real
account.

Never expose passwords, OTP secrets, session cookies, API keys, tokens,
or sensitive identity-document contents in logs or reports.

## 1.3 Project environment

-   Deployed marketplace: `https://supplyhub-store.vercel.app`
-   Previously supplied local path:
    `C:\Users\COLLINS\Desktop\mult vender ecommerce`
-   Work only in the correct existing SupplyHub repository/worktree.
-   User must be able to verify the completed work through the local
    development server.
-   Do not deploy.

If the current workspace differs from the path above, inspect and
confirm it is the correct repository. Do not create another project or
switch repositories without authorization.

------------------------------------------------------------------------

# 2. NON-NEGOTIABLE SAFETY RULES

## 2.1 Database and data protection

1.  Preserve all existing production and test data.
2.  Never run `prisma migrate reset`, `prisma db push`, `migrate dev`
    against a shared/production database, `TRUNCATE`, broad `DELETE`,
    reseeding of existing users, or destructive database commands.
3.  Do not drop, rename, recreate, or rewrite existing tables, columns,
    enums, or relations in a way that risks existing data.
4.  Prefer reviewed, additive, backward-compatible Prisma migrations.
5.  Inspect the actual Prisma version and database configuration first.
    This project has used Prisma 7 with a driver adapter; do not assume
    older Prisma configuration.
6.  Verify the database target before any migration. Do not expose
    credentials.
7.  Migrations may be applied only to a clearly isolated local/test
    database. If only shared Supabase/production is available, prepare
    and validate the migration as far as possible, but do not apply it.
8.  **Do not apply migrations to production/shared Supabase without
    separate explicit user approval.**
9.  Never edit migration history manually or delete an applied
    migration.
10. Never create test accounts or test orders in production.
11. Test data may be created only in an isolated local/test database,
    clearly identified as test data.
12. Preserve existing orders, payments, refunds, seller records, courier
    records, verification records, fees, and audit history.

## 2.2 Git and deployment

-   No commit, push, merge, rebase, cherry-pick, or deployment.
-   Never use `git add .` or `git add -A`.
-   Never reset, stash, clean, discard, or overwrite existing user
    changes.
-   Inspect and record initial `git status` and diffs before editing.
-   Preserve unrelated uncommitted work.
-   All changes remain local until separately approved.

## 2.3 Scope and engineering quality

Do not change unrelated Marketplace, catalogue, Seller onboarding, Legal
Center, authentication, payment provider, refund, or Admin features
unless a direct integration is essential. Preserve shared component
behavior and add regression tests.

Every implementation phase must connect frontend, backend, database,
authorization, and required notifications. Do not deliver mockups, fake
success states, hardcoded couriers, fake GPS coordinates, static ETA, or
client-only assignment logic.

Validate all sensitive actions server-side. Do not trust client-supplied
user IDs, roles, prices, fees, shipment statuses, or assignment IDs. Use
transactions, uniqueness constraints, idempotency, and concurrency
controls.

Keep the existing design language and make all new screens mobile
responsive. Prevent IDOR and cross-user data exposure.

------------------------------------------------------------------------

# 3. REQUIRED BUSINESS RULES

## 3.1 Buyer fulfilment choice

At checkout, the Buyer chooses: - **Independent Delivery Person**, where
service and eligibility rules permit. - **Self Pickup**.

Do not show Seller-Managed Driver. The Seller cannot override the
Buyer's selected fulfilment method.

Persist the selected method against the correct order/shipment. It must
survive refreshes and subsequent workflow steps.

Self Pickup must never enter courier matching, offers, assignment,
driver navigation, live courier tracking, or courier OTP. Show
appropriate collection instructions and status.

## 3.2 Product payment versus delivery fee

-   Product/order amount continues through the existing SupplyHub
    payment flow.
-   Buyer pays the delivery fee directly to the assigned Independent
    Delivery Person at the destination.
-   Delivery fee must not pass through SupplyHub, Seller, Lynx, or
    Seller payout/settlement.
-   SupplyHub takes no commission on the delivery fee.
-   Record expected fee separately from actual reported fee, payment
    method, and audit evidence.
-   OTP confirms Buyer receipt and acknowledgement of the recorded fee
    collection; it does **not** independently prove that cash or mobile
    money was transferred.
-   Any supported mobile-money transaction reference/evidence must be
    recorded separately.

## 3.3 Independent courier eligibility

Only an approved, eligible, verified, online, available Independent
Delivery Person within the applicable service area can receive an offer.
Reuse existing approval/verification fields and services. Do not invent
a parallel approval mechanism.

Suspended, rejected, unverified, offline, busy, unavailable, or
out-of-area couriers must not receive offers.

## 3.4 Automatic matching and assignment

Implement this SupplyHub dispatch strategy:

1.  Find eligible Independent Delivery Persons.
2.  Rank primarily by ETA to the Seller's pickup location, not raw GPS
    distance alone.
3.  Offer to the best eligible candidate.
4.  Each offer has a **20-second acceptance window**.
5.  If declined or expired, close it and offer to the next eligible
    candidate.
6.  If no candidate accepts, expand the search radius and continue,
    respecting service-area and eligibility rules.
7.  Assignment must be atomic: only one courier can own a shipment.
8.  On successful assignment, close/invalidate all other active offers
    for that shipment.
9.  Prevent duplicate offers, concurrent assignment, retry races, and
    late acceptance.
10. Do not require Admin approval for routine assignment.

This is SupplyHub's selected sequential nearest-eligible-first strategy,
inspired by common dispatch patterns. Do not claim to reproduce Bolt's
proprietary internal algorithm.

**No-courier fallback remains a user decision.** If no eligible courier
accepts, show Buyer and Seller a truthful searching/pending state. Do
not silently change fulfilment to Self Pickup or another method. Keep
the order in a safe pending/searching state and report that an automatic
fallback needs the user's decision.

## 3.5 Seller preparation and two-party pickup handover

In Seller Dashboard → Orders → relevant order → Delivery Details, show
the assigned Independent Delivery Person's name, photo/contact where
permitted, vehicle/plate where available, acceptance/arrival progress,
timestamps, and handover status.

Pickup sequence: 1. Courier accepts assignment. 2. Courier navigates to
Seller's pickup location. 3. Courier records arrival through an
authenticated server action. Record GPS evidence only when available;
never fabricate it. 4. Seller verifies the correct order/package. 5.
Seller presses **Confirm Handover** only after physically handing the
parcel to the courier. 6. Courier separately presses **Confirm Package
Received** only after physically receiving it. 7. Shipment becomes
`PICKED_UP` only after both confirmations are valid and recorded.

If only one party confirms, keep a pending handover state. Show which
confirmation is outstanding. Provide a support/escalation path.

Seller cannot confirm for courier. Courier cannot confirm for Seller.
Record order/shipment, Seller ID, courier ID, each actor, timestamps,
pickup coordinates when available, and audit events.

There is **no Pickup OTP**. Do not create one.

Inspect the current state machine first. Reuse existing statuses or add
only the minimum safe additive fields/events/statuses. Do not blindly
duplicate existing states.

## 3.6 Live navigation and location privacy

After successful handover: - Courier receives the Buyer's destination
and navigation. - Courier app sends GPS updates to the backend using the
existing architecture. - Buyer sees the assigned courier's live location
during active delivery. - Seller sees relevant delivery progress. -
Buyer sees only the courier assigned to that Buyer's active order. - Do
not expose location to unrelated Buyers or Sellers. - Stop active
location sharing after delivery completion or cancellation. - Handle
denied permissions, poor GPS accuracy, missing updates, and stale
location honestly. Display last-updated time. - Derive ETA from current
routing/location data. Never hardcode it. - Prefer existing Leaflet +
OpenStreetMap implementation if suitable. Do not introduce a paid map
provider or new credentials without approval.

## 3.7 Dedicated Buyer tracking page

Provide **My Orders → Track Delivery** for Independent Delivery orders.
It must be a real tracking experience, not a status-only label.

Show: - Selected fulfilment method. - Live map and assigned courier's
current location during active delivery. - Route/destination guidance
where supported. - Courier name and photo where available. - Courier
contact action/details under existing privacy rules. - Vehicle
make/model and plate where available and permitted. - ETA derived from
routing/location data. - Timeline: courier assigned, travelling to
Seller, arrived at pickup, Seller handover confirmed, courier receipt
confirmed, picked up, on the way, arrived at Buyer destination,
delivered. - Expected delivery fee, actual reported fee, collection
method, and acknowledgement state where appropriate. - Searching state
when matching is ongoing. - Last location update time and stale-location
messaging. - Automatic updates through existing realtime support or
controlled polling.

Self Pickup must show collection instructions/status and must not show
courier tracking or OTP.

## 3.8 Destination arrival, fee collection, final OTP

1.  Courier records arrival at Buyer destination.
2.  Courier physically hands the parcel to Buyer.
3.  Courier records actual delivery fee collected and payment method
    (cash or a supported direct-to-courier mobile-money method).
4.  Record fee collection separately from package receipt.
5.  Only after the fee collection record exists may courier request the
    single final **Delivery Completion OTP**.
6.  Send OTP to the correct Buyer through the existing verified
    notification channel.
7.  Buyer provides OTP only after receiving the parcel and
    paying/acknowledging the fee.
8.  Courier submits OTP through an authenticated action.
9.  Server validates expiry, single use, attempt limits, rate limits,
    correct shipment, correct Buyer, and assigned courier.
10. On success, mark `DELIVERED`, recording package receipt and fee
    acknowledgement as distinct facts with audit history.

Use only one final Delivery Completion OTP. Never request it before
physical handover and fee collection are recorded.

If Buyer disputes receipt/fee or does not provide OTP, do not force
`DELIVERED`. Preserve an exception/support path.

------------------------------------------------------------------------

# 4. THE EXACT 8 PHASES

There must be exactly eight phases. Do not add, merge, reorder, or skip
phases. Phase 1 is read-only. Each implementation phase must include
connected frontend + backend + database behavior and tests. Do not start
the next phase before the current phase's acceptance gate, unless the
user explicitly instructs Qoder to execute the full roadmap
continuously.

## PHASE 1 --- Architecture & Existing System Audit (READ-ONLY)

**Objective:** Understand the current implementation and establish a
safe baseline.

Inspect: - Repository, branch/worktree, initial `git status`,
uncommitted changes. - Next.js routes/layouts for Buyer, Seller,
Independent Delivery Person, Admin. - Authentication, sessions, roles,
authorization helpers, server actions, API routes, GraphQL/resolvers
where applicable. - Prisma version/configuration, schema, migration
history, adapter, relations, indexes, constraints, enums. - Independent
courier registration, verification, approval, vehicle, service areas,
online/availability, GPS/location records. - George's existing
account/profile/application state, read-only. - Existing Seller
account/shop state, read-only. - Checkout, order creation, payment,
delivery fee calculation, shipment creation, order state machine. -
Existing matching/assignment/offers code and previous Open Delivery Pool
work. - Seller order detail/delivery views. - Independent courier
dashboard and My Deliveries. - Buyer My Orders/tracking routes. - Map,
GPS, realtime/polling infrastructure. - OTP, delivery proof, fee
records, notifications, audit log, exception handling. - Admin delivery
monitoring and permissions. - Existing test suites, fixtures, scripts,
and mobile test setup.

### Audit the old Open Delivery Pool / previous Phase 3 attempt

Previous local work reportedly introduced a `ShipmentDeliveryRequest`
model, request services/actions, pool listing queries, Available
Deliveries and My Requests UI, Seller request review,
notification/audit/localization changes, tests, and an unapplied
migration reportedly named `20261213000001`.

Inspect the actual repository and migration history. Confirm which files
exist and whether any related migration has been applied anywhere.

The new design is automatic sequential matching, not a general open pool
where drivers browse and request jobs. Retire old-workflow-exclusive
code only after mapping dependencies. Preserve shared courier account,
verification, vehicle, service-area, shipment, notification, audit,
localization, and Phase 1/2 infrastructure. Never delete an applied
migration or edit migration history. If migration status cannot be
proven, leave it untouched and report the blocker.

### Audit accounts

Identify the existing Seller account and George (`george@gmail.com`)
read-only. Confirm Buyer-only test-account creation is possible in an
isolated local/test database.

### Phase 1 deliverable and gate

Provide a report with architecture/file paths, schema/state machine,
reusable services, account-state summary without secrets or sensitive ID
contents, old Phase 3 dependency map, gaps, DB target/safety, and test
baseline.

Phase 1 is read-only: no edits, migrations, account changes, data
writes, commits, or deployment. Present the report and wait for required
approval before implementation.

------------------------------------------------------------------------

## PHASE 2 --- Buyer Checkout & Delivery Selection

**Objective:** Connect fulfilment selection to real order/shipment
records and the existing payment flow.

### Buyer UI

-   Add/complete fulfilment choice in existing checkout.
-   Offer Independent Delivery and Self Pickup only.
-   Do not show Seller-Managed Driver.
-   Show applicable delivery fee and service availability for
    Independent Delivery.
-   Show pickup instructions for Self Pickup.
-   Preserve existing product total, discounts, tax, payment methods,
    and order summary.
-   Make the UI responsive and usable on mobile without zooming or
    horizontal overflow.
-   Do not silently change the selected fulfilment option.

### Backend/database

-   Persist fulfilment method on the correct order/shipment.
-   Link it to the correct Buyer and Seller/order.
-   Validate Independent Delivery eligibility for the destination
    server-side.
-   Store expected delivery fee separately from product price.
-   Keep product payment on the existing SupplyHub path.
-   Do not route delivery fee through SupplyHub if direct-to-courier
    payment is the business rule.
-   Self Pickup must never create a matching job.
-   Use a transaction for order and fulfilment persistence.
-   Make only necessary additive schema changes.

### Tests

-   Independent Delivery selection persists correctly.
-   Self Pickup selection persists correctly.
-   Self Pickup never enters matching.
-   Seller cannot override fulfilment.
-   Product payment remains unchanged.
-   Delivery fee is separate from product payment and Seller settlement.
-   Cross-Buyer access/change is rejected.
-   Invalid/unavailable fulfilment is rejected server-side.
-   Existing checkout/order regression tests pass.

### Gate

A real local checkout must persist the selected method and show it in
Buyer/Seller views. Report evidence and wait for acceptance before Phase
3.

------------------------------------------------------------------------

## PHASE 3 --- Independent Driver Matching & Assignment

**Objective:** Retire the old open-pool workflow safely and build the
new automatic matching engine.

### Retire old implementation

Map old pool/request-only UI, APIs, server actions, model, state, audit
labels, locale entries, and tests. Remove only code proven exclusive to
the retired workflow. Preserve shared courier, shipment, account
management, verification, notifications, audit, and Phase 1/2 features.
Do not delete applied migrations or any database records. Review the
diff for unrelated changes.

### Independent courier UI

Use George's existing Independent Delivery Person account. Provide: -
Online/offline control subject to eligibility. - Real availability/busy
state. - Incoming offer with order/shipment summary, pickup location,
destination area, pickup ETA/distance where permitted, fee information
where appropriate, and countdown. - Accept and Decline controls. -
20-second countdown. - Expired offers cannot be accepted late. - Active
accepted assignments list.

Do not create another courier account.

### Matching backend

-   Run matching server-side.
-   Include only approved, verified, eligible, online, available
    Independent Delivery Persons in service area.
-   Rank by ETA to Seller pickup location.
-   Offer to the best candidate for 20 seconds.
-   On decline/expiry, offer to the next candidate.
-   Expand radius under a controlled policy while respecting
    eligibility/service-area constraints.
-   Prevent repeated duplicate offers unless a defined retry policy
    allows them.
-   Record offer creation, expiry, decline, acceptance, and assignment
    events.
-   Use transaction/conditional update/unique constraint for atomic
    single-courier assignment.
-   Close all other active offers when assignment succeeds.
-   Make retries idempotent.
-   Do not depend on a browser tab staying open for timeout/matching.
-   Reuse existing background job/scheduler infrastructure. If none
    exists, propose the simplest safe option supported by the current
    stack. Do not add a paid dependency without approval.

### Buyer/Seller integration

-   Seller sees searching state then assigned courier.
-   Buyer sees a truthful searching state then assigned courier.
-   Persist and expose assignment only to the correct
    Buyer/Seller/courier.
-   Notify through existing notification infrastructure.
-   Seller does not manually choose or assign a courier.

### No courier accepts

Keep Buyer/Seller in truthful pending/searching state. Do not silently
switch fulfilment. Report the unresolved automatic fallback for user
decision.

### Tests

Eligible/ineligible filtering, 20-second expiry, decline/timeout
progression, radius expansion, concurrency, late acceptance,
idempotency, notifications, Buyer/Seller access boundaries, no
Seller-Managed Drivers in matching, and no old open-pool UI/actions.

### Gate

A real local order triggers matching; George receives and accepts an
offer if his existing status permits; database assignment is persisted;
Buyer/Seller see the correct state. Never change George to force a pass.
If blocked, report exact reason and use only an isolated test fixture if
safe. Wait for acceptance before Phase 4.

------------------------------------------------------------------------

## PHASE 4 --- Delivery Person Operations & Pickup

**Objective:** Implement the physical pickup flow with independent
Seller and courier confirmations.

### Courier UI

-   Show accepted assignment and pickup details.
-   Provide navigation to Seller.
-   Show order reference/package information.
-   Provide **I've Arrived at Pickup**.
-   Record arrival through authenticated server action, linked to
    courier and shipment.
-   Show handover progress and outstanding confirmation.
-   No Pickup OTP.

### Seller UI

In Seller Dashboard → Orders → Delivery Details: - Show assigned courier
identity/photo/contact and vehicle/plate where available/permitted. -
Show accepted, travelling, arrived, Seller confirmation, courier receipt
confirmation, and picked-up progress. - Notify Seller on arrival. -
Seller checks correct parcel and presses **Confirm Handover** only after
physical handover. - Show pending state until courier confirms
receipt. - Seller cannot confirm for courier.

### Backend/database

-   Reuse current shipment state machine where possible.
-   Record courier arrival.
-   Record Seller confirmation and courier confirmation separately.
-   Bind each action to correct authenticated user, role, shipment,
    Seller/courier, and timestamp.
-   Record pickup coordinates when available, including relevant
    accuracy/time metadata.
-   Transition to `PICKED_UP` only after both confirmations.
-   Reject cross-role impersonation.
-   Only owning Seller can confirm Seller handover.
-   Only assigned Independent Delivery Person can confirm package
    receipt.
-   Use atomic transition logic and immutable audit events.
-   Provide safe pending/dispute path if one confirmation is missing or
    disputed.

### Tests and gate

Test authorization, one-sided confirmation remains pending, both
confirmations produce exactly one pickup transition, idempotency, no
Pickup OTP, correct Buyer/Seller progress, and mobile usability. Wait
for acceptance before Phase 5.

------------------------------------------------------------------------

## PHASE 5 --- Live Navigation & Buyer Tracking

**Objective:** Deliver real navigation and a privacy-controlled Buyer
tracking page.

### Courier UI

After pickup, show Buyer destination/navigation. Send real GPS updates
during active delivery. Show permission denied, poor signal, stale
location, and retry states. Provide **Arrived at Destination**, recorded
server-side. No simulated movement.

### Buyer UI

Implement **My Orders → Track Delivery** showing: - Live map during
active delivery. - Assigned courier name/photo and permitted contact
details. - Vehicle and plate where available/permitted. - ETA from
current route/location data. - Real timeline with timestamps. - Last
location update time and stale-location warning. - Automatic
realtime/polling updates. - Searching state while matching is pending. -
Final status/history after completion/cancellation. - Self Pickup
collection instructions, with no courier map or OTP.

### Seller UI

Show relevant delivery progress for Seller's own order only.

### Backend/database

-   Store location updates with timestamp/accuracy and
    shipment/assignment linkage.
-   Only assigned courier may publish active shipment location.
-   Only owning Buyer, owning Seller, and authorized operational roles
    may read permitted tracking data.
-   Stop active location sharing after delivery completion/cancellation.
-   Apply sensible privacy/retention rules.
-   Derive ETA from actual routing/location data and handle provider
    failure honestly.
-   Avoid excessive writes/polling.

### Tests and gate

Test location authorization, Buyer/Seller scoping, location stop after
completion, stale GPS, no hardcoded ETA, realtime/polling, Self Pickup
isolation, and mobile map. Wait for acceptance before Phase 6.

------------------------------------------------------------------------

## PHASE 6 --- Delivery Completion, OTP & Fee Confirmation

**Objective:** Implement one final secure OTP after physical receipt and
fee collection have been recorded.

### Courier UI

After arrival and physical handover, record actual fee collected and
payment method (cash or supported direct-to-courier mobile money). Store
transaction reference/evidence separately if applicable. Only then
expose **Request Delivery Completion OTP**. Courier enters the OTP
provided by Buyer.

### Buyer UI

Notify Buyer only after courier has recorded handover/fee collection and
requested OTP. Buyer provides it only after receiving parcel and
paying/acknowledging the fee. Show recorded fee/payment method where
appropriate and provide dispute path.

### Backend/database

-   Reuse existing delivery OTP/proof infrastructure.
-   One final Delivery Completion OTP only.
-   Generate cryptographically securely; store hash/protected
    representation, never log plaintext.
-   Bind OTP to shipment, Buyer, assigned courier, and active delivery
    attempt.
-   Enforce expiry, single use, attempt/resend limits, and rate
    limiting.
-   Only assigned courier can request/submit; correct Buyer receives it.
-   Record package receipt and fee acknowledgement as distinct facts.
-   OTP does not independently prove actual financial transfer.
-   Mark `DELIVERED` only after successful OTP and all required prior
    conditions.
-   Prevent replay, cross-order use, brute force, and duplicate
    completion.
-   If Buyer disputes or refuses OTP, do not force `DELIVERED`; preserve
    exception/audit.
-   Never route delivery fee through SupplyHub, Lynx, Seller, or Seller
    settlement.

### Tests and gate

Test premature request rejection, wrong/expired/replayed/cross-order
OTP, rate limiting, single completion, correct recipient, no plaintext
leakage, dispute path, and fee separation. Wait for acceptance before
Phase 7.

------------------------------------------------------------------------

## PHASE 7 --- Admin Delivery Operations & Monitoring

**Objective:** Provide operational visibility and exception management
without requiring Admin approval for routine matching.

### Admin UI

Within existing Admin Dashboard, show: - Active matching/searching
shipments. - Offer and assignment state. - Assigned Independent Delivery
Person. - Eligibility/availability summary where permitted. -
Pickup/handover progress. - Active delivery, last location update, and
ETA where authorized. - Completion/OTP state without plaintext OTP. -
Expected versus reported fee and payment method. - Failed matching,
expired offers, stale location, pending handover, disputes, failed
completion. - Search/filter and detail/audit history using existing UI
conventions.

### Backend/security

-   Admin can inspect relevant delivery operations and audit events.
-   Exceptional actions require correct permission, reason, and
    immutable audit.
-   Normal matching/assignment remains automatic.
-   Never expose plaintext OTP.
-   Apply least privilege to location and personal data.
-   Do not create financial adjustments or route fees into SupplyHub
    settlement without explicit business authorization.

### Tests and gate

Verify Admin-only access, no OTP leakage, audited exceptional actions,
no routine Admin assignment approval, and privacy boundaries. Wait for
acceptance before Phase 8.

------------------------------------------------------------------------

## PHASE 8 --- End-to-End Testing, Security & Release Readiness

**Objective:** Complete integrated regression/security testing and leave
the local app available for the user's own inspection.

### Accounts

-   Existing Seller account: reuse.
-   George (`george@gmail.com`): reuse as the Independent Delivery
    Person.
-   Create Buyer test account(s) only, in isolated local/test
    environment.
-   Do not create Seller or Independent Delivery Person accounts.
-   Do not recreate/reset/delete/modify George or Seller.
-   Do not alter George's approval/verification status.
-   If existing accounts cannot safely authenticate locally, report why.
    Do not copy sensitive production credentials or records into an
    unsafe environment.

### Required end-to-end scenarios

**A. Successful Independent Delivery** 1. Buyer signs in and places an
order. 2. Buyer selects Independent Delivery. 3. Product payment uses
existing SupplyHub flow or safe test-mode equivalent. 4. Shipment enters
matching. 5. George receives an offer if his actual eligibility permits.
6. George accepts within 20 seconds. 7. Buyer and Seller see assignment.
8. Courier navigates to Seller and records arrival. 9. Seller confirms
handover. 10. Courier confirms package receipt. 11. Shipment becomes
picked up only after both confirmations. 12. Courier navigates to Buyer
and sends real GPS updates. 13. Buyer sees map, courier, ETA, and
timeline. 14. Courier records destination arrival. 15. Courier records
fee and payment method. 16. Courier requests final OTP. 17. Buyer
receives/provides OTP after physical receipt and fee
payment/acknowledgement. 18. Courier submits OTP. 19. Shipment becomes
delivered with correct audit and separate receipt/fee records.

**B. Decline/timeout:** First candidate declines or expires; next
candidate receives offer; no duplicate assignment.

**C. No courier accepts:** Buyer/Seller see truthful searching/pending
state; no silent fulfilment switch.

**D. Self Pickup:** Collection instructions/status only; no matching,
courier, GPS tracking, or OTP.

**E. Handover mismatch:** Only one party confirms; shipment remains
pending, not picked up.

**F. Security:** Test cross-Buyer/Seller access, unassigned courier
actions, forged confirmations, unauthorized GPS updates, OTP
replay/brute force/cross-order use, and premature completion. Verify
server-side rejection and audit.

### Regression and quality

Inspect `package.json` and use actual scripts. Run: - TypeScript
typecheck. - Lint. - Unit/integration tests. - Relevant Playwright/E2E
tests. - Production build. - Responsive checks at 360px, 390px, 768px,
825px, and desktop widths. - Main Buyer, Seller, and Independent
Delivery Person routes. - Existing authentication, checkout, order
history, Seller order management, courier onboarding/account access, and
Admin delivery regression.

Report failures honestly as newly introduced, pre-existing,
environment/fixture-related, or not run.

### Security review

Review authorization/object ownership, IDOR, assignment races, offer
expiry/replay, OTP hash/expiry/rate limits, location privacy/retention,
fee separation/integrity, validation, audit, secrets, and sensitive
error responses.

### Final report

Provide: 1. Summary for each of the eight phases. 2. Changed files
grouped by feature. 3. Schema changes and migration filenames. 4. Exact
database target used for tests and whether migrations were applied. 5.
Confirmation no production/shared migration was applied without
approval. 6. Confirmation George and Seller accounts were not
recreated/reset/modified. 7. Buyer test account email(s) and environment
only; no passwords. 8. Test command summaries/results. 9. Responsive
results. 10. Security results and remaining risks. 11. Blockers and
decisions still needed. 12. Final `git status`; confirm no
commit/push/merge/deploy. 13. Local URL/port and login routes. 14. Which
existing/test accounts the user can use, without secrets.

### Local server handoff --- mandatory

After implementation and tests: - Start the local development server
using the repository's correct command. - Confirm it starts and identify
the actual URL/port. - Keep the process running so the user can inspect
it. Use a persistent terminal/process if supported. - Do not stop it
after producing the report. - Verify the site is reachable and key
Buyer, Seller, and Independent Delivery Person routes load. - Do not
expose the local server publicly. - If the Qoder environment cannot keep
a process alive after task completion, state that clearly and give the
exact command and working directory. Never claim the server is running
if it is not.

### Final approval gate

After implementation, tests, safe database work, and local server
startup:

**STOP. Do not commit, push, merge, deploy, apply production/shared DB
migrations, or make further changes. Wait for the user's explicit
approval and feedback.**

If the user reports defects, fix locally, rerun relevant tests, keep the
server available, and wait again. Git operations, production migration,
and deployment each require separate explicit authorization.

------------------------------------------------------------------------

# 5. REQUIRED QODER EXECUTION ORDER

1.  Read this entire document.
2.  Inspect repository and initial Git state.
3.  Confirm correct SupplyHub workspace.
4.  Perform Phase 1 read-only audit.
5.  Present audit and wait for approval.
6.  Implement Phase 2 fully: UI + backend + database + tests; report and
    wait for acceptance.
7.  Implement Phase 3 fully: safely retire old pool-only code and build
    automatic matching; report and wait.
8.  Implement Phase 4 fully; report and wait.
9.  Implement Phase 5 fully; report and wait.
10. Implement Phase 6 fully; report and wait.
11. Implement Phase 7 fully; report and wait.
12. Implement Phase 8, full regression/security testing, and local
    server handoff.
13. Provide final report and stop for user approval.

If the user explicitly tells Qoder to execute all phases continuously,
it may proceed through intermediate gates while documenting each phase's
evidence. The final approval gate is still mandatory.

A phase is not complete just because code was written. It is complete
only when the actual UI/backend/database workflow is connected,
authorization is enforced, relevant tests pass, and acceptance evidence
is provided.

------------------------------------------------------------------------

# 6. DEFINITION OF DONE

The task is done only when: - Exactly these eight phases have been
implemented and reported. - Only Buyer, Seller, and Independent Delivery
Person participate in this delivery scope. - Seller-Managed Drivers are
excluded from checkout, matching, pickup, tracking, and completion. -
Existing Seller account is reused. - George (`george@gmail.com`) is
reused as the Independent Delivery Person. - Only Buyer test account(s)
are created, and only in isolated local/test environment. - Buyer can
select Independent Delivery or Self Pickup. - Automatic matching uses
sequential 20-second offers, eligibility checks, ETA ranking, and atomic
assignment. - Seller and courier independently confirm physical
handover. - Shipment reaches `PICKED_UP` only after both
confirmations. - Buyer has a dedicated live tracking page with courier
identity, location, ETA, and progress. - Delivery fee is paid directly
to courier and is separate from product payment and Seller settlement. -
One final OTP is used only after physical receipt and fee collection are
recorded. - Admin can monitor/manage exceptions without approving
routine assignments. - Database changes are safe, additive, reviewed,
and tested against the correct isolated database. - Existing
production/shared data is preserved. - Test, typecheck, lint, build,
security, and mobile results are honestly reported. - Local server is
running and user has its URL. - No commit, push, merge, production
migration, or deployment has occurred. - Qoder has stopped and is
waiting for explicit user approval.

**This document is the implementation authority. If existing code
conflicts with it, inspect and report the conflict; do not silently
violate these requirements.**
