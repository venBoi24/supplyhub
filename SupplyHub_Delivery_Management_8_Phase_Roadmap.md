# SUPPLYHUB --- DELIVERY MANAGEMENT SYSTEM

## Eight-Phase Implementation Roadmap

**Purpose:** This is the implementation roadmap for the SupplyHub
Delivery Person / Delivery Management System. The coding agent must read
and follow it before making changes.

**Fixed roadmap rule:** There are exactly eight phases. Do not add,
remove, rename, split, merge, reorder, or redefine phases unless the
project owner explicitly authorizes the change.

## Project-wide engineering rules

### Existing architecture

- Work within the existing SupplyHub codebase and architecture.
- Existing stack: Next.js App Router, React, TypeScript, Prisma 7,
  PostgreSQL/Supabase.
- Inspect existing code, schema, permissions, services, and workflows
  before changing them.
- Reuse existing shared authentication, authorization, storage, map,
  OTP, and delivery infrastructure where appropriate. Do not create
  duplicate systems unnecessarily.

### Database and production-data protection

- Preserve all existing production records and relationships.
- Never reset, truncate, reseed, recreate, or wipe the database.
- Never use `prisma migrate reset`, `db push`, or `migrate dev`
  against production.
- Inspect dependencies and data impact before removing or changing
  database objects.
- Prefer narrow, reviewed migrations.
- Do not delete existing users, courier profiles, verification
  documents, vehicles, shipments, assignments, delivery proofs, fee
  records, earnings, payouts, or audit history.
- The existing independent courier account `george@gmail.com` must
  remain untouched and independent. Do not duplicate, delete, reset,
  or reclassify it.
- Obtain explicit project-owner approval before applying destructive
  or production database migrations.

### Git and deployment restrictions

- Do not commit, push, merge, or deploy without explicit project-owner
  approval.
- Never use `git add .` or `git add -A`.
- Never use `git reset`, `git clean`, `git stash`, or commands that
  discard existing work.
- Preserve all pre-existing uncommitted changes and unrelated files.
- Test locally before release.

### Scope and quality

- Do not modify unrelated Buyer, Marketplace, Seller product/order,
  Legal Center, or other features unless a documented dependency
  requires a narrowly scoped change.
- Maintain responsive mobile and desktop interfaces.
- Every feature must be connected end-to-end: database, server-side
  logic, authorization, API/actions, and visible frontend.
- A database model, API endpoint, or hidden route alone does not
  constitute a completed feature.
- Do not report a phase complete while required workflows remain
  unimplemented or unverified.
- Do not begin the next phase until the current phase meets its
  acceptance criteria and the project owner accepts the result.

### Delivery Person types and authority

There is one Delivery Person role (use the existing role model,
currently `COURIER` where applicable) with two explicit registration
sources: - `INDEPENDENT` - `SELLER_MANAGED`

Persist the source explicitly. Do not infer it only from the presence or
absence of a Seller/vendor ID.

**Independent Driver** - Registers independently. - Completes the
independent verification requirements. - Admin reviews and
approves/rejects independent drivers.

**Seller-Managed Driver** - Is created directly by a Seller through the
Seller Dashboard. - Seller submits the driver's details and required
identity materials. - Driver activates the account, signs in, and
confirms their information. - The associated Seller reviews and
approves/rejects that driver. - Admin has system-wide visibility and
exceptional oversight, but is not a mandatory approver for every
Seller-Managed Driver. - Seller A must never manage Seller B's drivers.

Both types use the same shared Delivery Person Dashboard.

---

# PHASE 1 --- ARCHITECTURE & DATABASE AUDIT

**Status: Completed --- read-only audit.**

## Objective

Understand the existing delivery architecture, database, user journeys,
permissions, and implementation gaps before making changes.

## Scope

1.  Inspect database schema, tables, enums, indexes, constraints, and
    relationships relevant to delivery.
2.  Inspect authentication, role assignment, registration, account
    activation, and authorization.
3.  Inspect Independent Driver registration and verification.
4.  Inspect Seller-Managed Driver functionality and Seller-to-driver
    associations.
5.  Inspect Admin Delivery management and review capabilities.
6.  Inspect courier profiles, applications, documents, vehicles,
    shipments, assignments, delivery proofs, OTPs, and related records.
7.  Inspect delivery-fee handling, earnings, payouts, and settlement
    structures.
8.  Inspect frontend routes, layouts, navigation, mobile behavior,
    server actions, API routes, services, and tests.
9.  Identify security gaps, missing relationships, incomplete workflows,
    and duplicated functionality.
10. Produce a factual audit report with findings, dependencies, risks,
    and a phased implementation plan aligned with this roadmap.

## Restrictions

- Read-only. Do not edit source files or schema.
- Do not create or apply migrations.
- Do not modify production records.
- Do not commit, push, or deploy.

## Acceptance criteria

- Architecture and data relationships are documented.
- Existing workflows and permissions are mapped.
- Gaps are recorded with evidence.
- Production data and uncommitted work are confirmed protected.
- Audit report is delivered for project-owner review.

---

# PHASE 2 --- DELIVERY PERSON ACCOUNT MANAGEMENT

**Status: In progress.**

## Objective

Implement secure account management for Independent and Seller-Managed
Delivery Persons, including account creation, identity submission,
verification, approval authority, Seller association, and delivery-fee
collection records.

## A. Independent Driver account workflow

1.  Preserve the existing independent self-registration workflow.
2.  Allow the driver to submit identity and other documents required by
    the existing independent verification policy.
3.  Preserve applicable vehicle and licence requirements for independent
    drivers.
4.  Keep the account restricted until required verification and Admin
    approval are complete.
5.  Admin must be able to review, approve, or reject independent
    drivers.
6.  Record review decisions, reasons, timestamps, and actors in audit
    history.
7.  Do not allow a Seller to approve, reclassify, or take ownership of
    an independent driver.

## B. Seller-Managed Driver account creation --- required workflow

The Seller creates an actual Delivery Person account directly through:

**Seller Dashboard → Delivery → Couriers → Add Delivery Person**

This is not an invitation-only registration workflow. Do not retain the
previous invitation-only experience as the primary workflow, and do not
merely rename invitation controls.

### Seller data-entry requirements

The Seller enters the driver's information directly: - Full legal
name. - Email address. - Phone number. - NIDA number. - Driver
photograph/selfie. - NIDA document photograph or scanned copy. - Other
essential identity fields required by the existing data model and
verification flow.

The Seller must be able to capture or upload the photograph and NIDA
document during account creation.

### Account creation requirements

When the Seller submits the form: 1. Create a real user account. 2.
Create or associate the Delivery Person profile. 3. Explicitly persist
registration source as `SELLER_MANAGED`. 4. Associate the driver with
the Seller creating the account. 5. Save identity details and private
verification documents. 6. Set account activation and verification
states correctly. 7. Use a safe transaction or equivalent consistency
mechanism for related records. 8. Prevent duplicate accounts and unsafe
reassignment of existing accounts.

The Seller must never set, receive, or know the driver's password.
Provide secure account activation/password setup: - Use a
cryptographically secure, one-time token. - Store only a hash of the
token. - Enforce expiry and one-time use. - Support safe
invalidation/replacement where necessary. - Never expose passwords or
reusable secrets to the Seller.

If the email already belongs to an existing user, do not take over that
account, create a duplicate, or silently associate it with another
Seller. Handle the case safely and explain the permitted next step.

The driver must explicitly accept/acknowledge the Seller association
during activation.

## C. Seller-Managed verification and approval

Seller-Managed Driver verification requires ONLY: - Driver
photograph/selfie. - NIDA number and NIDA document.

Do not require independent-driver-only documents such as a driving
licence, vehicle licence, vehicle registration card, or logbook for this
Seller-Managed identity workflow.

After activation, the driver signs in through normal SupplyHub
authentication and can review/confirm submitted information. The driver
uses the existing shared Delivery Person Dashboard.

Clearly identify the account as **SELLER-MANAGED DRIVER** and display
the associated Seller's name.

Approval lifecycle: 1. Seller creates the actual driver account and
submits identity details. 2. Driver activates the account and accepts
the association. 3. Driver signs in and confirms their information. 4.
Seller reviews the driver's information, selfie, and NIDA. 5. The
associated Seller approves or rejects the driver. 6. Approval grants the
appropriate permitted delivery access. 7. Rejection keeps the driver
restricted and communicates the reason.

**The associated Seller is the normal and final approver for their
Seller-Managed Drivers. Admin approval must not be required for every
Seller-Managed Driver.** Admin may retain exceptional
oversight/intervention permissions.

## D. Seller Dashboard --- Couriers management

Replace the obsolete invitation-only Couriers interface with a complete
Seller driver-management interface: - Add Delivery Person form. - List
of the Seller's own drivers. - Driver details and photograph. - NIDA
information and secure document viewer. - Account activation status. -
Driver confirmation status. - Verification status. - Approve/reject
actions and rejection reason. - Relevant driver status and delivery
history where supported.

Enforce Seller ownership on every server-side read and write. Seller A
must never access or manage Seller B's drivers.

## E. Admin Dashboard --- Seller-Managed Drivers oversight

Provide a dedicated area under:

**Admin Dashboard → Delivery → Seller-Managed Drivers**

Admin must be able to: - View Seller-Managed Drivers across all
Sellers. - Identify the Seller associated with each driver. - Search by
permitted driver identifiers. - Filter by Seller, activation status, and
verification status. - Inspect identity information and private
documents according to authorized permissions. - View account,
association, approval, and audit history. - Retrieve records for one
Seller or multiple Sellers.

This is an oversight interface, not a mandatory approval queue for
routine Seller-Managed Driver approvals.

## F. Seller-driver association lifecycle

1.  Persist Seller association explicitly.
2.  Enforce association ownership in all queries and mutations.
3.  Prevent silent reassignment between Sellers.
4.  If association removal is supported, preserve the driver's account,
    documents, vehicle, verification history, shipment history,
    earnings, and audit records.
5.  Block or safely restrict association removal when active delivery
    obligations exist.
6.  Record association creation, acknowledgement, changes, and removal
    in audit history.

## G. Delivery-fee collection

Apply the agreed business rule: - Product price is paid online through
SupplyHub. - Delivery fee is paid directly by the buyer to the Delivery
Person. - The Delivery Person may accept cash or other supported
collection methods they configure. - Delivery fees do not pass through
SupplyHub or the Seller. - SupplyHub does not hold, transfer, or settle
delivery fees. - SupplyHub charges no commission on delivery fees. -
Record expected fee, actual fee, collection method, confirmation state,
timestamp, shipment reference, courier reference, and audit
information. - Reuse the existing OTP delivery-proof mechanism to
provide evidence of delivery and fee receipt where applicable. - OTP is
evidence/confirmation only; it must not become payment processing. -
Never route delivery fees through Lynx or the Seller
product-payment/payout flow.

## H. Security and account restrictions

Implement and test: - Role-based access control. - Seller ownership
validation. - Secure account activation. - Token hashing, expiry, and
one-time use. - Duplicate email protection. - Private NIDA and
identity-document access. - Safe document storage. - Approval-based
delivery access restrictions. - Protection against account takeover and
unauthorized reassignment. - Audit logs for creation, updates,
verification, approval, rejection, and association changes.

## Phase 2 acceptance criteria

- Seller creates a real Seller-Managed Driver account and submits all
  required identity materials.
- Driver securely activates the account, sets their own password,
  signs in, and acknowledges the Seller association.
- Driver sees the Seller-Managed designation and associated Seller in
  the shared dashboard.
- Driver confirms submitted information.
- Associated Seller reviews and approves/rejects the driver.
- Admin views and filters Seller-Managed Drivers across Sellers
  without mandatory routine approval.
- Independent registration and Admin approval remain functional.
- Association ownership and access controls are tested.
- Delivery-fee recording and OTP confirmation are implemented and
  tested.
- Frontend, backend, database, and authorization are integrated.
- Relevant unit, integration, security, and responsive tests pass.
- No existing production records are lost or reclassified.

---

# PHASE 3 --- DELIVERY PERSON MAIN DASHBOARD

## Objective

Provide one complete, responsive dashboard for all approved Delivery
Persons, whether Independent or Seller-Managed.

## Scope

1.  Build the main Delivery Person dashboard using the existing shared
    application architecture.
2.  Provide an overview of the driver's operational status and delivery
    statistics.
3.  Show available, assigned, active, and completed deliveries as
    supported by the delivery state model.
4.  Provide access to the driver's profile and account information.
5.  Show verification and account status.
6.  Clearly identify Seller-Managed Drivers and display their associated
    Seller.
7.  Provide online/offline or availability controls where supported by
    business rules.
8.  Display relevant notifications and operational alerts.
9.  Provide delivery history and appropriate detail views.
10. Ensure navigation between dashboard sections is clear and
    consistent.
11. Ensure mobile-first usability and desktop responsiveness.
12. Enforce server-side authorization for every dashboard data request.

## Acceptance criteria

- Independent and Seller-Managed Drivers use the same dashboard.
- Each driver sees only their own permitted data and assigned work.
- Seller-Managed identity and Seller association are clearly
  displayed.
- Dashboard metrics reflect persisted data.
- All dashboard actions connect to working backend operations.
- Mobile and desktop layouts are tested.
- Existing Seller, Admin, and Buyer interfaces remain unaffected.

---

# PHASE 4 --- LIVE NAVIGATION

## Objective

Provide Delivery Persons with reliable map-based navigation and live
location capabilities for assigned deliveries.

## Scope

1.  Integrate with the existing map implementation and provider where
    practical (currently Leaflet with OpenStreetMap raster tiles).
2.  Implement location permission handling and clear user controls.
3.  Capture and update the driver's live GPS location while an
    authorized delivery is active.
4.  Display the driver's current location on the map.
5.  Display relevant pickup and destination locations.
6.  Provide route visualization between the driver's location, pickup,
    and delivery destination.
7.  Provide distance and estimated time of arrival when reliable routing
    data is available.
8.  Provide turn-by-turn guidance where an appropriate
    routing/navigation implementation is available.
9.  Update route information when the driver's position or destination
    changes.
10. Support rerouting when the driver deviates from the route, where
    supported by the selected routing service.
11. Handle denied permissions, unavailable GPS, weak connectivity, and
    stale location data.
12. Clearly communicate location-sharing state to the driver.
13. Apply appropriate privacy and retention controls to location data.
14. Avoid excessive GPS writes and unnecessary battery consumption.

## Acceptance criteria

- Authorized active drivers can share location.
- The map displays accurate, timestamped location information.
- Pickup and destination points are correct.
- Route, distance, and ETA are shown only when supported by reliable
  data.
- Permission and connectivity failures are handled gracefully.
- Location data is not exposed to unauthorized users.
- Mobile behavior and performance are tested.

---

# PHASE 5 --- DELIVERY OPERATIONS

## Objective

Implement the end-to-end operational workflow for accepting, collecting,
transporting, and completing deliveries.

## Scope

1.  Present eligible delivery assignments to the appropriate Delivery
    Person.
2.  Allow the driver to accept or reject an assignment according to
    assignment rules.
3.  Prevent unauthorized access to another driver's assignments.
4.  Enforce valid shipment and assignment state transitions on the
    server.
5.  Provide pickup details and pickup confirmation.
6.  Provide information required to collect the correct order from the
    Seller or pickup location.
7.  Support delivery-in-progress status updates.
8.  Support buyer contact and delivery instructions through approved
    application mechanisms.
9.  Confirm delivery using the existing OTP/proof-of-delivery mechanism.
10. Record delivery completion time, responsible driver, shipment, and
    required proof.
11. Support failed delivery, buyer unavailable, incorrect address,
    damaged package, cancellation, and other defined exceptions.
12. Record exception reasons and relevant evidence.
13. Prevent duplicate completion, replayed OTPs, and invalid state
    transitions.
14. Keep Seller, Buyer, Admin, and Delivery Person views synchronized
    with authoritative shipment state.
15. Preserve a complete delivery event and audit history.

## Acceptance criteria

- A valid assignment can be accepted and processed through the full
  delivery lifecycle.
- Invalid transitions and unauthorized actions are rejected
  server-side.
- Pickup and delivery confirmation are recorded accurately.
- OTP and proof-of-delivery controls resist replay and unauthorized
  use.
- Failed-delivery and exception workflows are usable and auditable.
- Seller, Buyer, and Admin views show consistent shipment status.
- Mobile and desktop workflows are tested.

---

# PHASE 6 --- EARNINGS & SELLER SETTLEMENT

## Objective

Provide accurate, auditable earnings and settlement records for Delivery
Persons and Sellers, while keeping product payments and delivery-fee
collections separate.

## Scope

1.  Inspect and reuse existing earning and payout status enums and
    related infrastructure where appropriate.
2.  Define and implement required earning records and relationships.
3.  Record earnings against the correct completed delivery and
    responsible Delivery Person.
4.  Apply approved business rules for who owes each amount and when it
    becomes payable.
5.  Provide a Delivery Person earnings summary and transaction history.
6.  Provide Seller-related settlement records where applicable.
7.  Provide payout status, payout history, and reconciliation records.
8.  Support authorized manual payout recording if that remains the
    approved operational method.
9.  Record adjustments, reversals, disputes, and corrections with audit
    history.
10. Prevent duplicate earning creation and duplicate settlement.
11. Keep product payments, SupplyHub commission, Seller payouts, and
    direct-to-courier delivery fees logically and financially separate.
12. Do not route direct-to-courier delivery fees through SupplyHub
    payment processing or Seller settlement.
13. Provide Admin reporting and reconciliation views with appropriate
    permissions.

## Acceptance criteria

- Earnings are generated only from valid qualifying delivery events.
- Calculations follow approved business rules.
- Duplicate earnings and payouts are prevented.
- Each financial record is traceable to its source delivery and
  relevant parties.
- Direct-to-courier delivery fees remain outside SupplyHub settlement.
- Authorized users can inspect relevant statements and statuses.
- Reconciliation and audit tests pass.

---

# PHASE 7 --- ADMIN DELIVERY MANAGEMENT

## Objective

Provide Admin with a centralized operational and oversight interface for
the complete Delivery Management System.

## Scope

1.  Provide a dedicated Admin Delivery area.
2.  Provide system-wide Delivery Person visibility.
3.  Separate and filter Independent and Seller-Managed Drivers.
4.  Show the Seller associated with each Seller-Managed Driver.
5.  Provide driver search and filters.
6.  Provide oversight of verification and account status.
7.  Preserve Admin approval authority for Independent Drivers.
8.  Provide exceptional intervention capabilities for Seller-Managed
    Drivers without making Admin the routine approver.
9.  Provide Seller-driver association oversight.
10. Provide shipment and assignment monitoring.
11. Provide delivery status and exception monitoring.
12. Provide access to authorized delivery proofs and audit history.
13. Provide earnings, payout, and reconciliation reporting as
    implemented in Phase 6.
14. Provide dispute and operational investigation tools where required.
15. Enforce strict permissions and record all sensitive Admin actions.
16. Ensure the interface is responsive and consistent with the dedicated
    Admin layout.

## Acceptance criteria

- Admin can inspect delivery operations across the platform.
- Independent and Seller-Managed Drivers are clearly distinguished.
- Admin approval of Independent Drivers remains intact.
- Seller-Managed Drivers remain subject to their associated Seller's
  normal approval authority.
- Admin can investigate and intervene exceptionally with an audit
  trail.
- Shipment, assignment, exception, and financial information is
  accurate.
- Unauthorized access and actions are blocked and tested.

---

# PHASE 8 --- TESTING & RELEASE

## Objective

Verify that the complete Delivery Management System is secure,
integrated, reliable, responsive, and ready for an explicitly authorized
release.

## Scope

### A. Functional testing

- Independent Driver registration, verification, and Admin approval.
- Seller-created Seller-Managed Driver account creation.
- Driver activation and password setup.
- Driver sign-in and Seller association acknowledgement.
- Driver information confirmation.
- Seller review and approval/rejection.
- Admin Seller-Managed Driver oversight and filtering.
- Seller-to-Seller access isolation.
- Shared Delivery Person Dashboard.
- Availability and dashboard operations.
- Live location and navigation.
- Assignment acceptance and delivery operations.
- Pickup, OTP, proof of delivery, and exception handling.
- Delivery-fee recording and confirmation.
- Earnings, payouts, and settlement records.
- Admin monitoring and reporting.

### B. Security testing

- Authentication and authorization.
- Role and ownership enforcement.
- Seller-to-Seller data isolation.
- Independent versus Seller-Managed authority boundaries.
- Activation token expiry and replay protection.
- Duplicate account and account-takeover protection.
- Private NIDA/document access.
- OTP replay and misuse protection.
- Shipment and assignment authorization.
- Sensitive-action audit logging.
- Input validation and server-side state enforcement.

### C. Database and migration testing

- Review every migration before application.
- Confirm production data preservation.
- Validate foreign keys, uniqueness, indexes, and constraints.
- Confirm existing accounts and delivery history remain intact.
- Document rollback/recovery considerations without running
  destructive rollback operations against production.
- Confirm no unintended schema or data changes.

### D. Integration and regression testing

- Test Seller, Admin, Buyer, and Delivery Person interactions.
- Test relevant server actions, API routes, services, and frontend
  views.
- Confirm unrelated Marketplace, Seller, Buyer, and Legal
  functionality remains intact.
- Run relevant unit, integration, and end-to-end tests.

### E. Responsive and performance testing

- Test common mobile viewport sizes, including narrow screens.
- Test tablet and desktop layouts.
- Verify camera/document capture behavior on supported mobile devices.
- Check map and GPS behavior on mobile.
- Check loading, empty, error, and offline states.
- Check for unnecessary polling, GPS writes, and performance
  regressions.

### F. Release readiness

- Run lint.
- Run TypeScript/type checking.
- Run unit and integration tests.
- Run end-to-end tests where required accounts and data are available.
- Run the production build.
- Report skipped tests and explain why they were skipped.
- Document unresolved issues and operational prerequisites.
- Produce a release-readiness report.

## Release restrictions

- Testing and release preparation do not grant permission to deploy.
- Do not commit, push, merge, or deploy without explicit project-owner
  approval.
- Do not apply production migrations without required review and
  approval.
- Release only after the project owner reviews and authorizes it.

## Acceptance criteria

- All critical workflows pass.
- Security and ownership tests pass.
- Existing production data is preserved.
- No critical or high-severity unresolved defects remain.
- Skipped tests and unverified workflows are explicitly documented.
- The project owner receives an evidence-based release-readiness
  report.

---

# Mandatory Agent Execution Protocol

Before starting: 1. Read this entire document. 2. Inspect repository
state and existing uncommitted changes. 3. Identify the current phase
and its outstanding acceptance criteria. 4. Inspect relevant code,
schema, migrations, and tests before editing. 5. Present a concise
implementation plan and identify proposed database changes. 6. Do not
start a later phase while the current phase remains incomplete.

During implementation: 1. Work only within the current authorized phase. 2. Preserve existing user and production data. 3. Keep backend,
frontend, authorization, and tests integrated. 4. Add or update tests
for every meaningful behavior change. 5. Do not silently change business
rules or approval authority. 6. Stop and ask the project owner when a
requirement is ambiguous or a potentially destructive database change is
necessary.

At phase completion, report: - Files created, modified, and removed. -
Database changes and migration status. - User-facing workflows
completed. - Security and authorization controls. - Tests executed with
exact results. - Tests not executed and reasons. - Known defects and
outstanding work. - Confirmation that no commit, push, merge, or
deployment occurred.

**The project owner is the only authority who can approve changes to
this roadmap, production database operations outside the explicitly
approved scope, Git publication, or deployment.**
start the live server so i can preview the changes
