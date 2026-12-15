# SupplyHub

A premium multi-vendor marketplace built with Next.js 16, TypeScript, Tailwind CSS, PostgreSQL,
Prisma, and a server-first security model.

Live demo: <https://supplyhub-store.vercel.app>

## Status

The core marketplace is implemented through Phase 8. Guests and signed-in customers keep a
server-owned cart, checkout re-checks prices and stock, and placing an order creates one parent
order with a vendor order per studio plus immutable item snapshots. Orders are paid through the
LynxPay sandbox in Tanzanian shillings, stock reservations are released when payment never
arrives, and administrators reconcile payments, refunds, commission, and manual vendor payouts.
Seller onboarding is a four-step sequence that ends in document verification, a studio listing
waits in `PENDING_REVIEW` until an administrator approves it, the studio workspace reports gross
order value and open work from real rows, the home page surfaces new arrivals by day / week /
month, and the whole interface ships in five languages (see
[Seller experience and localization](#seller-experience-and-localization)). The PWA shell
(manifest, service worker, offline page) and the operations dashboards are in place; open Phase 9
release items are listed under [Decisions and deviations](#decisions-and-deviations).

Delivery is implemented across the eight approved phases of
[SupplyHub_Delivery_Management_8_Phase_Master_Plan.md](SupplyHub_Delivery_Management_8_Phase_Master_Plan.md):
a paid vendor order creates one shipment per studio, distance-based delivery fees are quoted before
checkout and collected by the courier on arrival, independent couriers are matched server-side with
20-second offers, pickup is a two-party handover, completion uses a buyer-bound one-time code, the
courier reports real GPS fixes to a buyer tracking page, and administrators work shipment decisions
and disputes from `/admin/delivery`. Courier onboarding, seller-managed delivery people, and what
is still not built are described in [Delivery](#delivery). The full delivery specification and its
M1 history remain in [docs/delivery/README.md](docs/delivery/README.md).

The Legal Center at `/legal` serves eight working-draft documents from a server-only registry with
SHA-256 fingerprints. Nothing is published and no acceptance is recorded until counsel publishes a
document; see [Legal Center](#legal-center).

The Phase 3 gate is covered by unit tests that prove customers, vendors, and administrators cannot
read or mutate another user's or studio's private resources, including suspended accounts,
pending or rejected applications, and order access across vendors. The Phase 4 gate adds tests for
vendor product isolation, generated storage keys, image type and size validation, search query
parsing, and inventory constraints. The Phase 5 gate adds unit tests and PostgreSQL integration
tests for mixed-vendor carts, tampered client prices, unavailable stock, concurrent checkout, and
transaction rollback. The Phase 6 gate adds tests for webhook signature verification and replay
windows, provider amount mapping, commission and refund ledger arithmetic, payment validation, and
PostgreSQL integration tests proving that a browser redirect alone never marks an order paid,
duplicate and out-of-order webhooks resolve safely, and payment, refund, and payout totals
reconcile. The integration suites run when `TEST_DATABASE_URL` is set.

## Cart and checkout (Phase 5)

- Carts live in PostgreSQL. Signed-in carts are keyed by user; guest carts are keyed by a random
  token whose SHA-256 hash is stored in the database. The raw token lives only in an httpOnly
  cookie, and guest carts expire after 30 days. Signing in or signing up merges the guest cart into
  the account cart with an atomic upsert.
- Cart lines store only `productId` and `quantity`. Prices, names, stock, and availability are read
  from the database on every render, so a client cannot change a price or total.
- Checkout requires an active customer account, a fresh delivery address, and a rate limit of ten
  submissions per ten minutes. The cart row is locked with `SELECT … FOR UPDATE`, every line is
  re-validated (published product, approved studio, active department, matching currency, quantity
  within stock), and stock is decremented with a conditional update so concurrent checkout cannot
  oversell.
- A successful transaction writes the parent order, one vendor order per studio, item snapshots,
  `SALE` inventory movements, and an audit entry, then clears the cart. Any failure rolls back the
  whole transaction.
- Orders start as `AWAITING_PAYMENT` and reserve stock for `CHECKOUT_RESERVATION_MINUTES`
  (default 15). Expired reservations are released lazily on order reads and before checkout,
  incrementing stock once and recording a `RELEASE` movement. Every order status is visible at
  `/orders/[orderNumber]`, with history at `/account/orders`.
- Only the customer who placed an order and administrators can read the parent order. A studio opens
  its own vendor order at `/vendor/orders/[id]` — its lines, the delivery address needed to hand the
  parcel over, and the status timeline — never the buyer's payment record or another studio's lines.
- An unpaid order keeps its reservation until payment completes or the reservation expires.
  Shipping and tax remain uncalculated configurable placeholders.

## Payments and reconciliation (Phase 6)

- **Provider.** Payments run through [LynxPay](https://lynxpay.africa/) using the sandbox API. The
  adapter interface in `src/server/payments/gateway.ts` keeps provider details behind one boundary;
  `src/server/payments/lynxpay/` holds the client, request schemas, amount mapping, and signature
  verification. A `manual` gateway is available for local development without provider keys.
- **Currency.** The demo catalogue and checkout use TZS because LynxPay settles in Tanzanian
  shillings. Amounts are stored as `numeric` and converted to integer cents before arithmetic;
  nothing financial uses floating point.
- **Initiation.** `POST /v1/payments` receives the merchant net amount. LynxPay charges its fee on
  top, so the customer pays the gross amount while the merchant ledger credits the order total. The
  UI states this explicitly before payment starts.
- **No payment from a redirect.** A return from the hosted card page only refreshes status. An order
  becomes `PAID` only after a signed webhook or a server-to-server status check reports
  `completed`. A failed or abandoned payment leaves the order awaiting payment until its
  reservation expires.
- **Webhooks.** `POST /api/webhooks/lynxpay` verifies `hex(HMAC-SHA256(secret, timestamp + "." +
rawBody))` before parsing, enforces the timestamp tolerance, accepts the previous secret inside
  its rotation window, caps the body size, and rejects non-JSON payloads. Deliveries are recorded
  once by provider delivery ID, so duplicates and out-of-order events cannot double-apply a
  transition; a late failure event cannot reverse a successful payment. Unknown or invalid requests
  are logged without payment or personal data.
- **State and ledger.** Attempts are idempotent per order attempt, and every accepted event is
  persisted before the payment state changes. A successful payment writes an immutable
  `CommissionLedger` entry per vendor order: gross sale, platform commission at the configured
  basis points, and the vendor earning. The default is 1000 bps (10%) under rule version
  `configurable-default-v1`; both values are configuration, not business policy.
- **Refunds.** Administrators can refund a payment in full or in part. Refund amounts are validated
  against the remaining balance, split across vendor orders by largest remainder, and written as
  negative ledger reversals so commission and vendor balances fall proportionally. Payment, order,
  and refund statuses are updated in one transaction.
- **Payouts.** Vendor earnings are reserved as administrators create payout records for a period,
  marked paid when funds leave manually, and reconciled to close the record. Balances separate
  earned, reserved (still held), paid out, and available amounts, so a payout cannot exceed what the
  ledger supports and settling a transfer moves the amount out of the reserved bucket.
- **Reconciliation.** `/admin/payments` lists every attempt with order, method, gross, fee, net,
  refunded, and ledger-net columns, flags any row whose totals do not reconcile, and shows refund
  history. `/admin/payouts` shows studio balances and payout records. These screens are read-only
  summaries over the ledger, so they cannot disagree with it by construction.

## Catalog and inventory (Phase 4)

- Products are owned by exactly one studio. Every studio write scopes by the session's vendor ID
  server-side; another studio's product ID returns 404. Image uploads, stock adjustments, edits,
  publishing, and archiving all re-check ownership.
- An object a studio creates lands in `PENDING_REVIEW` with no `publishedAt`, so it stays out of the
  storefront until an administrator approves it in `/admin/products`; approval writes `PUBLISHED` with
  the timestamp. Editing an object that is already live updates the storefront row in place. An
  administrator writing on a vendor's behalf publishes instantly. Legacy `DRAFT` or `REJECTED` objects
  can be self-published or deleted from the studio, any live object can be archived, and stock can
  always be adjusted so inventory stays accurate. Every publish, archive, and delete decision is
  written to the audit log.
- Uploads accept JPEG, PNG, WebP, GIF, AVIF, or BMP up to 5 MB, verified by magic bytes rather than
  the declared MIME type. Keys are generated server-side as `products/<productId>/<uuid>.<ext>`, so
  a client cannot choose a path, overwrite another object's image, or upload SVG or executable
  content.
- Development storage is a local driver at `.local/uploads` behind the `/media/[...key]` route,
  which serves only known image extensions with immutable caching and rejects traversal. The
  storage interface and an S3-compatible driver are separated so a production bucket can replace
  the local driver without touching feature code.
- Stock is an integer on the product plus an append-only `inventory_movements` ledger (delta, note,
  author, timestamp). Adjusting stock in the studio and opening stock at creation both write a
  movement; stock may never go negative.
- Search matches names, summaries, descriptions, materials, studio names, and cities using a
  denormalized normalized search column. Listing pages support department filtering, price and
  recency sorting, and clamped pagination.
- Departments (categories) are managed at `/admin/categories`: create, edit, and archive. An
  archived department and its objects disappear from the public catalog.

## Accounts and studio review (Phase 3)

- Auth.js v5 with a Credentials provider, JWT sessions (seven days, 24-hour refresh) and Argon2id
  password hashing. Sign-in verifies a dummy hash for unknown emails so responses do not reveal
  whether an account exists. Google is appended only when `AUTH_GOOGLE_CLIENT_ID` and
  `AUTH_GOOGLE_CLIENT_SECRET` are both set, and every Google sign-in must first pass a six-digit code
  emailed to that address (10-minute TTL, five attempts, five sends per hour); the session stays
  pending until then, and the provider link is written to the account only after the code passes.
- Every session read re-checks role, status, `sessionVersion`, and vendor status in PostgreSQL.
  Suspended accounts and revoked sessions stop working on the next request, and admin promotion or
  vendor approval applies without re-login.
- Verification and password-reset tokens are single-use, expiring, and stored only as SHA-256
  hashes. Resetting a password increments `sessionVersion`, ending every other session.
- Sign-up and sign-in are rate limited per email and per address. Limits are held in process
  memory, so a multi-instance deployment needs a shared store.
- Email delivery uses SMTP through Nodemailer when `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASSWORD`
  are set. Without SMTP, development writes to `.local/mail-outbox/` and production logs
  `email.delivery_unconfigured` without sending.
- Server-only policy functions in `src/server/auth/policies.ts` decide vendor, account, admin, and
  order access; page guards redirect to sign-in or `/account?denied=…`.
- Seller onboarding is four steps — account, company details, shop details, verification — and step
  completion comes only from the `companyCompletedAt`, `shopCompletedAt`, and
  `verificationSubmittedAt` columns, never from the client. `requireOnboardingAccess()` refuses a
  skipped step server-side, and company and shop details keep separate fields so the two forms no
  longer overwrite each other's name.
- Applications move `ONBOARDING → PENDING → APPROVED | REJECTED`; approval promotes the owner to
  `VENDOR`, and every decision writes an audit entry. Verification itself has named states —
  `NOT_SUBMITTED`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `RESUBMISSION_REQUIRED` — held in
  `vendors.verification_status` and read together with `vendors.status` through
  `src/features/vendors/verification.ts`, which still tolerates the legacy `PENDING`/`SUBMITTED` rows
  an un-migrated database holds.
- The studio is readable before approval. `/vendor`, `/vendor/products`, `/vendor/orders` and
  `/vendor/more` use `requireVendorStudioRead()`, which admits any non-suspended shop and returns
  `canTrade` (`status === "APPROVED"` **and** `verificationStatus === "APPROVED"`). A pack still with
  the review team shows `/vendor/onboarding/review`, and a refused shop is told why on the read-only
  overview. Every mutation — product detail and new listing, order detail and status changes,
  earnings, settings, deliveries, couriers, exports — still calls `requireApprovedVendor()` or
  `isVerifiedSeller()`, so a read door can never become a trading one. Only a suspended shop is
  bounced out of the studio entirely.
- Step four closes while a pack is under review: `requireOnboardingAccess()` redirects
  `/vendor/onboarding/verification` to `/vendor/onboarding/review` until an administrator either
  decides or asks for captures back. Requesting a resubmission moves the shop to
  `ONBOARDING` + `RESUBMISSION_REQUIRED`, clears `verificationSubmittedAt`, names the specific
  documents, and reopens the step for the seller.
- Verification uploads (selfie, national ID, business licence, registration) reuse the courier
  document rules: content type, size, and magic bytes are checked server-side, the key is generated
  as `vendor-documents/<vendorId>/<uuid>.<ext>`, and bytes are served only through
  `/api/vendor/documents/[documentId]` to the owning seller and reviewing administrators — never a
  public URL and never the service-worker cache. Each capture is saved on its own by
  `POST /api/vendor/onboarding/verification/documents`, so a blurry card is retaken without resending
  the pack, and the wizard is rebuilt from `vendor_documents` rows on every render.
- The selfie is expected to come from a phone, not a laptop webcam. The desktop panel mints a handoff
  link: 32 random bytes, shown once as a QR and a URL, stored only as its SHA-256 hash in
  `vendor_verification_handoffs`, valid ten minutes, single-use, and never a login — a stranger's
  phone sees a sign-in page, and a link that belongs to somebody else is refused without being spent.
  Once spent, the token leaves the address bar through `history.replaceState` rather than a redirect,
  and a pending Google session carries it through `/verify-sign-in?next=`.
- The origin inside that QR is resolved by `scannableOrigin()` in
  `src/server/security/request-origin.ts`, never trusted from a header alone. In production a
  non-loopback `NEXT_PUBLIC_SITE_URL` outranks every header — a forged `Host` must not mail a live
  code to an attacker's domain — then `X-Forwarded-Host`/`Host` over https. In development a loopback
  tab is replaced by this machine's LAN address, because a phone reads `localhost` as itself. When no
  scannable origin resolves, the panel is not offered at all.
- Two consequences of that LAN address are worth knowing while testing. `next dev` serves its client
  runtime only to hosts in `allowedDevOrigins`, so `next.config.ts` fills that list with the machine's
  own addresses plus `DEV_ALLOWED_ORIGINS` (hostnames only, dev-only); a new DHCP lease needs a dev
  restart. And a plain-`http` LAN origin is not a secure context, so the phone browser still refuses
  `getUserMedia` — the step says so rather than pretending. Use the published https site, or Chrome's
  `#unsafely-treat-insecure-origin-as-secure` flag for that origin, to shoot the selfie locally.
- The desktop is not asked to refresh. While a handoff link is outstanding, the studio watches
  `GET /api/vendor/onboarding/verification/status` — a `no-store` read of one document row, one spent
  handoff row, and the shop's two status columns — on the cadence `decideWatchTick()` specifies in
  `src/features/vendors/capture-watch.ts`: 2.5s, doubling to a 30s ceiling, parked while the tab is
  hidden, woken by `online`/`visibilitychange`, and given up after ten minutes. When the phone's selfie
  lands, the waiting panel is replaced in place by the saved capture and the wizard stays on the same
  step; the seller never reloads and the loop stops the moment the answer is there. Scheduling is kept
  out of the component so `tests/unit/capture-watch.test.ts` can pin it, and
  `tests/unit/selfie-handoff-watch.test.tsx` pins the flip, the back-off on a dead network, and the
  recovery when it returns.
- **Sign-out is a route, not a rendered redirect.** Every control that ends a session posts a plain
  `<form method="post">` to `POST /api/auth/sign-out`: `isSameOriginWrite` gates the write, the session
  cookie is deleted (`everywhere=1` also increments `sessionVersion`, which retires the account's other
  devices), and the reply is a 303 to a site-relative `next` — anything protocol-relative, absolute, or
  malformed falls back to `/`. A hydrated tab posts it with `fetch` and then moves the client router, so
  the click is answered in a few hundred milliseconds instead of the seconds it takes to render the home
  page inside a server action's response. A row inside a Radix menu cannot rely on the click default,
  because a menu item cancels it, so `SignOutMenuItem` owns its form and calls `requestSubmit()` on
  select and stays open reading "Signing out…" until the page moves. Buyer, seller, admin, and courier
  headers all go through `SignOutButton` / `SignOutMenuItem`; there are no per-role sign-out paths.
- Any page that needs a camera must be listed in `CAMERA_ROUTES` in `next.config.ts`; every other
  route is served `Permissions-Policy: camera=()`, and Chrome then rejects `getUserMedia` before
  application code runs. `tests/unit/camera-permission-policy.test.ts` and
  `tests/unit/handoff-origin.test.ts` pin both halves of those splits.
- Sign-in destinations are role- and state-aware: administrators go to `/admin`, delivery companies
  to `/courier/company`, couriers to their workspace, application steps, or status screen according
  to their lifecycle, sellers to `/vendor` (onboarding, review, appeal, or workspace), and buyers to
  `/account`. An explicit safe `next` path still wins for the role's own area. Approved delivery
  persons land in the courier workspace even if their role column is still `CUSTOMER`, and courier
  sessions are kept out of the buyer account panels.
- The first administrator is created with `npm run admin:promote -- you@example.com` after the
  account registers. There is no self-service admin sign-up.

## Storefront (Phase 2, now database-backed)

- The catalogue was prototyped as an isolated demo layer and moved to PostgreSQL in Phase 4. The
  surfaces, prices, and photography carried over; catalog reads now come from the seeded database.
- Every surface still labels the catalogue as a preview. "Add to cart" opens a real server cart,
  checkout records a real order, and payment opens in the LynxPay sandbox.
- Typography pairs Bricolage Grotesque (display), Geist (body), and Geist Mono (labels). The maker
  label is the signature element and travels from product cards to detail pages.
- Motion uses only gentle reveals and does not hide content without JavaScript hydration.
  `prefers-reduced-motion` removes both the global transitions and the reveal offset.
- No 3D is used in this phase. The editorial hero relies on photography and type, which keeps the
  largest contentful paint fast and the experience consistent on low-end devices.
- Demo photography in `public/images/demo/` is generated for this preview and contains no real
  product claims or trademarks.
- Lighthouse: accessibility, best practices, and SEO score 100 on the home page (desktop) and
  product detail (mobile).

## Seller experience and localization

- **Listing review.** An object a studio creates is `PENDING_REVIEW` and stays invisible on the
  storefront until an administrator approves it in `/admin/products`. The studio shows how many
  objects are waiting and the reviewer's note. See
  [Catalog and inventory](#catalog-and-inventory-phase-4).
- **Seller overview.** `/vendor` opens with four figures — gross order value, paid orders, listings,
  and listings awaiting review — each compared with the previous window, then a 7/30/90-day
  sales-and-orders chart drawn with plain flexbox, the pending-work queue, the shop-status card, and
  quick links derived from the same `studioTabs` source the navigation uses. Unpaid and cancelled
  orders are excluded, only gross value is shown, and a window containing another currency says so
  instead of hiding the difference. The arithmetic lives in `src/features/vendors/overview.ts`.
- **Studio workspace.** The studio is its own workspace rather than a settings page. One navigation
  table in `src/components/vendor/studio-tabs.ts` feeds three views: the desktop floating rail
  (Dashboard, Products, Orders, Deliveries, My Drivers, Earnings, Sales Receipts, Settings), the
  phone dock (Home / Products / Orders / Deliveries / More), and the More sheet. The rail and header
  use the courier workspace's dark navy glass, the phone active state is violet, and this palette is
  scoped to the studio's own elements so the storefront, account, courier, and admin bars keep the
  marketplace orange. The studio shell has an explicit Sign out button and renders only studio
  navigation — the buyer bar is not shown on the seller side, because studio owners sell rather than
  shop.
- **Studio pages.** Sales receipts at `/vendor/receipts` print to PDF and are never presented as an
  official TRA fiscal document. The notification inbox lives at `/vendor/notifications`, the shop
  profile at `/vendor/shop`, and the overview links to deliveries, drivers, orders, and earnings
  from the same navigation table. Seller onboarding drafts are saved server-side through
  `/api/vendor/onboarding/draft`, and sign-up sends `?accountType=SELLER` and `COURIER` links into
  their own one-URL-per-step flows.
- **New arrivals on the home page.** The storefront home shows the latest objects with Today /
  This week / This month tabs (`?new=day|week|month`). Windows are calendar-based (midnight today,
  Monday-start week, first of the month) and filter on `publishedAt`. The logic lives in
  `src/features/catalog/new-arrivals.ts` and is covered by unit tests.
- **Five languages.** The interface ships in English, Kiswahili, Arabic (RTL), Chinese, and French.
  Dictionaries live in `src/i18n/messages/<locale>.json`; server components read translations through
  `getServerI18n()` and client components through `useI18n()` / `useT()`. The preference is persisted
  in a first-party cookie and mirrored to localStorage, with no URL/locale routing, so every typed
  route and canonical link keeps working. A parity test (`tests/unit/i18n.test.ts`) requires all five
  dictionaries to share identical keys. The locale is resolved on the server (cookie →
  `Accept-Language` → default) and the root layout renders `<html lang>`/`dir` from it while seeding
  the client provider with the same dictionary, so there is no inline bootstrap script and no
  client-side language flip.

## Legal Center

- `/legal` lists eight working-draft documents — General Terms of Service, Buyer Terms, Seller
  Agreement, Delivery Partner Agreement, Privacy Policy, Refund & Cancellation Policy, Acceptable
  Use & Security Policy, and Dispute Resolution Policy — each readable at `/legal/[slug]`. Drafts
  show their version, prepared date, intended roles, and a SHA-256 fingerprint of the canonical
  English text from the server-only registry in `src/content/legal/registry.ts`.
- Every document is currently a working draft: the pages state that none has an effective date, a
  reviewer, an approved version, or project-owner publication. Nothing in the application can set a
  document to `PUBLISHED`; publication stays a human legal-review step.
- Acceptance evidence exists ahead of publication but stays inert. `recordLegalAcceptances()` in
  `src/server/legal/acceptance.ts` refuses to record against a document that is not `PUBLISHED`,
  and the sign-up, seller verification, and courier review forms receive no acceptance controls
  while the pack is unpublished. The `LegalAcceptance` model lives in `prisma/schema.prisma`; its
  table migration and guardrail triggers are prepared but not applied, and the service never reads
  the table while every document is a draft. The design proposal is in
  `docs/legal/PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md`.

## Delivery

- **Checkout quote.** Checkout offers `PICKUP` or `DELIVERY`. A delivery quote is computed per
  studio from the buyer's shared coordinates and the studio's stored coordinates with a haversine
  distance, `DELIVERY_RATE_PER_KM_CENTS` (default 20000, i.e. TZS 200/km) and a minimum
  `DELIVERY_MIN_FEE_CENTS` (default 50000, i.e. TZS 500). The server re-derives the distance and
  fee during checkout; the client quote is never trusted. The sum is stored as
  `orders.shippingTotal`, but the fee is paid to the courier on arrival, so it is not part of the
  LynxPay charge, the vendor subtotal, commission, or seller settlement. `computeQuote()` also
  implements `FLAT`, `ZONE`, `FREE`, and `SELLER_SPECIFIC` for quoting; weight pricing, persisted
  zone/pricing-rule tables, and `SELLER_DELIVERY`/`STORE_PICKUP` checkout options are not built.
- **Shipment per studio.** An order that reaches `PAID` creates one shipment per vendor order,
  proportional to those lines, idempotent on the unique `vendor_order_id`. Status changes run
  through the state machine in `src/server/delivery/transitions.ts`, which stamps timestamps and
  records `ShipmentStatusHistory`.
- **Independent-courier matching.** A `SUPPLYHUB_COURIER` shipment at `READY_FOR_PICKUP` is matched
  server-side by `startMatching()` in `src/server/delivery/matching.ts`: approved, online,
  independent drivers (`vendorId: null`) inside their service area are ranked through the ring
  ladder in `src/features/delivery/matching-policy.ts` (3/5/8/13/21/34 km, then a coverage
  fallback) by distance to pickup, and one driver receives a `PENDING` offer with
  `expiresAt = now + 20s`. Accept, decline, and expiry are conditional writes, so two drivers cannot
  win the same offer; a declined or lapsed offer passes to the next ranked driver. An empty board
  sends the seller a `shipment.no_driver` notice and records `matching_exhausted`. Advancement runs
  from `instrumentation.ts` on long-lived Node servers and from the secret-guarded
  `GET /api/delivery/matching/cron` (`DELIVERY_CRON_SECRET`) on serverless deployments; seller
  polling and the courier heartbeat are extra sweep triggers. Sellers never pick an independent
  driver.
- **Seller-managed delivery people.** Sellers can add their own delivery persons at
  `/vendor/couriers`. They are real user accounts created without a password and activated by a
  one-time hashed 72-hour link at `/courier/activate/[token]`; the seller's approval is the only
  gate for them, with NIDA + selfie documents. They stay separate from independent matching.
- **Courier application and verification.** `/courier/register` has one URL per step — account,
  personal, vehicle, service, identity/verification, review. Documents and the live selfie are
  captured on the device in hand; the live selfie may also use a single-use desktop→phone QR
  handoff. Captures record method and provenance. An explicit selfie deferral is stored and
  audited, and the administrator's approve/reject decision is the only thing that approves a
  courier.
- **Courier workspace.** `/courier` is a full workspace: overview, offers, deliveries, shipments,
  earnings, performance, reviews, map, notifications, identity/documents, support, and settings
  (account, security, vehicle, preferences, legal, verification, issues), plus a public
  `/courier/preview`. Delivery companies keep `/courier/company` for drivers and vehicles. Courier
  earnings are a live summary of delivered shipment fees.
- **Pickup, handover and completion.** For an independent courier, pickup is a two-party handover:
  the selling studio confirms handover and the courier confirms receipt
  (`shipment_pickup_confirmations`, unique per shipment + party), and the shipment becomes
  `PICKED_UP` only when both rows exist. The courier marks `ARRIVED_AT_DESTINATION` before
  completion. The completion code is generated by the courier, emailed to the buyer, bound to the
  buyer's account, stored only as a salted SHA-256 hash, with a 10-minute TTL, five attempts, and
  five generations per hour. `DeliveryProofType` carries photo and signature values, but only OTP
  is wired into the UI and actions. The direct delivery fee is recorded in `delivery_fee_records`
  with an optional transaction reference and a confirmation status; SupplyHub does not settle it.
- **Live tracking.** While a shipment is active, the courier's device posts real GPS fixes to
  `POST /api/delivery/shipments/[shipmentId]/location`; fixes are stored as
  `shipment_location_pings` beside the latest position on the courier profile, pruned after the
  retention window, and read only while the shipment is active. The buyer's tracking page at
  `/account/deliveries/[shipmentId]` shows the timeline, the shipment map, and the delivering
  courier's last fix. No coordinates, courier positions, ETAs, or tracking events are fabricated; a
  location that was never reported is shown as unknown.
- **Disputes and admin operations.** Buyers, sellers, and couriers can open a delivery dispute; it
  is a record and an admin queue, and opening one never moves the shipment or adjusts money.
  Administrators work the console at `/admin/delivery`: courier, company, and document queues;
  courier approve, reject, return-to-review, and withdraw-approval actions; independent and
  seller-managed driver directories; shipment detail and review; disputes; audit. Every read and
  mutation goes through the authorization matrix in `src/server/delivery/access.ts`, and privileged
  changes write audit entries.
- **Private documents.** Courier and seller verification documents are validated by magic bytes,
  stored under server-generated keys, and streamed only through
  `/api/delivery/documents/[documentId]` and `/api/vendor/documents/[documentId]` to their owner or
  a reviewing administrator — never a public URL and never the service-worker cache.
- **Not built.** Courier payout requests and disbursement records, photo/signature proof of
  delivery, weight-based pricing, persisted delivery zones or pricing-rule tables, and live
  turn-by-turn navigation/ETA estimation are not built.

## Mobile navigation

Every role's phone bars are painted by one module, `src/components/mobile/mobile-chrome.tsx`, so the
marketplace, the buyer's account, the seller studio, the courier desk and the admin desk show the same
floating dock instead of five versions of it. Below `lg` each dock is a 4.5rem navy panel pinned 12px plus
the device's home indicator off the bottom edge, full width inside that inset and capped at `30rem`, so a
tablet keeps phone proportions; at `lg` the decorations switch off and each role's own desktop bar or rail
resumes. Page content reserves `calc(5.25rem + env(safe-area-inset-bottom))` under it, in one CSS rule for
all four clearance classes.

The dock answers to the scroll: it is back while you move down the page, out of the way when you turn
around and scroll up to look at something, and always present at the top of a page. The move is one CSS
transform on the panel — never on the pinned `nav`, which would turn the bar into its own backdrop root and
blur an empty box — coalesced into a single animation frame, with an 8px jitter band, no re-render unless
the answer changes, and no subscription at all when motion is reduced or the viewport is not a phone. A
tucked bar is `pointer-events: none` and `inert`, so it cannot be clicked or tabbed into.
`docs/11-mobile-navigation-and-responsive-standard.md` is the contract, and
`tests/unit/dock-scroll-tuck.test.tsx` pins the rule on all five docks through their real components.

## Requirements

- Node.js 22.12 or newer (CI pins Node 24 via `.nvmrc`)
- npm 10 or newer
- PostgreSQL 15+ **or** the local Prisma Postgres dev server

## Setup

```bash
npm install
cp .env.example .env
```

Set `DATABASE_URL` in `.env` to a PostgreSQL instance and `AUTH_SECRET` to 32 random bytes
(base64). For a disposable local database:

```bash
npm run db:dev -- -d
```

Copy the printed connection string into `.env`, then apply migrations and seed the demo catalog:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Payments read provider configuration from the same validated environment:

```dotenv
PAYMENT_PROVIDER="lynxpay"
LYNXPAY_API_KEY="lynx_test_sk_..."
LYNXPAY_SIGNING_SECRET="..."
LYNXPAY_WEBHOOK_SECRET="..."
LYNXPAY_WEBHOOK_SECRET_PREVIOUS=""
LYNXPAY_BASE_URL="https://api.lynxpay.africa"
PLATFORM_COMMISSION_BPS="1000"
COMMISSION_RULE_VERSION="configurable-default-v1"
```

Google sign-in is optional and stays hidden until both values exist:

```dotenv
AUTH_GOOGLE_CLIENT_ID="..."
AUTH_GOOGLE_CLIENT_SECRET="..."
```

Its confirmation code and the account verification and reset mails all travel through the same SMTP
path, so a Google-only deployment still needs the `SMTP_*` variables or reads the development
outbox.

Use sandbox keys only; live credentials belong in a deployment secret store. The deployment scope is
read from `VERCEL_ENV`, not guessed from `NODE_ENV` (Vercel builds Preview with `NODE_ENV=production`
too): Preview accepts only a `lynx_test_sk_` key, Production accepts only a `lynx_live_sk_` key, and
the published sandbox demo pair is reserved for a local machine. The outbound `LYNXPAY_SIGNING_SECRET`
and inbound `LYNXPAY_WEBHOOK_SECRET` are separate credentials and neither substitutes for the other;
the previous webhook secret stays valid for 24 hours during rotation. In development, leaving
`LYNXPAY_API_KEY` and `LYNXPAY_SIGNING_SECRET` unset falls back to LynxPay's published sandbox
credentials, which only reach the simulation environment. Without valid credentials the storefront,
accounts, and orders still work, but starting a payment or refund fails with a configuration error.
The `LYNXPAY_WEBHOOK_SECRET` has no default: without it the webhook endpoint returns 503 and orders
can only advance through a server-side status check. Register
`https://<your-host>/api/webhooks/lynxpay` in the LynxPay dashboard and use the same signing secret
in `LYNXPAY_WEBHOOK_SECRET`.

Delivery pricing and matching read these optional variables at runtime:

```dotenv
DELIVERY_RATE_PER_KM_CENTS="20000"
DELIVERY_MIN_FEE_CENTS="50000"
DELIVERY_MATCHING_SCHEDULER="auto"   # auto | off | on
DELIVERY_MATCHING_TICK_MS="5000"
DELIVERY_CRON_SECRET="..."           # 16+ chars; enables GET /api/delivery/matching/cron
```

`DELIVERY_RATE_PER_KM_CENTS` and `DELIVERY_MIN_FEE_CENTS` are configurable defaults for the
distance quote, not settled business policy. The scheduler runs an in-process matching sweep on
long-lived Node servers; on Vercel's serverless runtime set `DELIVERY_CRON_SECRET` and schedule a
call to `GET /api/delivery/matching/cron` with the secret. The route is inert without the secret.

Open `http://localhost:3000`. Health status is available at `GET /api/health`. Verification and
password-reset emails are sent over SMTP when the `SMTP_*` variables are set; otherwise they are
written to `.local/mail-outbox/` in development. Open the newest file to follow the link. Port 465
uses implicit TLS; other ports use STARTTLS when the server offers it. A Gmail account needs an app
password, not the account password. Verification links use `NEXT_PUBLIC_SITE_URL`, falling back to
`AUTH_URL` and then the Vercel deployment origin when it is left at localhost.

The seller verification QR follows the same value, with one difference: while `NODE_ENV` is not
`production`, `NEXT_PUBLIC_SITE_URL="http://localhost:3000"` is ignored and the code points at this
machine's LAN address so a phone on the same Wi-Fi can open it. Leave it at localhost while
developing and set the real public https origin in the deployment — nothing else has to change, and
no LAN address can reach a production QR. For a tunnel or a custom dev hostname, add it to
`DEV_ALLOWED_ORIGINS` (hostnames only, no scheme or port) and restart `npm run dev`, because
`next.config.ts` reads it once at start.

To run the PostgreSQL integration gates, point `TEST_DATABASE_URL` at a migrated database before
`npm run test`. CI starts a PostgreSQL 17 service and applies migrations before running the suite.
The local `prisma dev` server holds a single database session, so run the integration files
sequentially against it (`npx vitest run tests/integration --no-file-parallelism`); a normal
PostgreSQL instance has no such limit. LynxPay tests use a fake gateway and never call the network.

### Demo accounts

The seed is idempotent and safe to re-run. All demo accounts use the password `SupplyHub!2026`:

| Email                        | Role                                    |
| ---------------------------- | --------------------------------------- |
| `admin@supplyhub.test`       | Administrator (moderation, departments) |
| `customer@supplyhub.test`    | Customer                                |
| `studio@atelier-nord.test`   | Studio owner — Atelier Nord             |
| `studio@field-and-form.test` | Studio owner — Field & Form             |
| `studio@loom-house.test`     | Studio owner — Loom House               |

Seeded products, studios, and orders are demo content. The storefront banner and footer label the
catalogue as a preview, and payments run against the LynxPay sandbox in TZS.

## Deployment (Vercel + Supabase)

The app reads its database from `DATABASE_URL` or, when that is absent, from the Supabase keys
below. Key names are fixed: `SUPABASE_TRANSACTION_POOLER_KEY`, `SUPABASE_SESSION_POOLER_KEY`, and
`SUPPABASE_Direct_connection_KEY` (the misspelling is part of the deployed key name). The resolver
lives in `src/lib/config/database-url.ts`.

- A non-loopback `DATABASE_URL` always wins.
- On Vercel (`VERCEL=1`) or when `DATABASE_URL` points at localhost, the app prefers
  `SUPABASE_TRANSACTION_POOLER_KEY`; the pooler is forced to port 6543 for serverless connections.
- Migrations need a session connection. `vercel-build` runs `prisma generate && prisma migrate
deploy && next build`, and the Prisma config resolves the session pooler key on port 5432.
- Supabase's pooler presents a private CA, so Supabase URLs are rewritten to `sslmode=no-verify`
  (encrypted, certificate not verified). Remove that rewrite only if the CA is trusted by Node.
- Production refuses to start with a loopback `DATABASE_URL`.
- Seller verification ships three migrations. `20261208000000_verification_device_handoff` adds the
  `PENDING_REVIEW` and `RESUBMISSION_REQUIRED` labels to `VendorVerificationStatus` plus the audit and
  token-purpose labels the flow writes; `20261208000001_seller_verification_states` remaps the legacy
  `SUBMITTED` rows onto those names, idempotently and without deleting or narrowing anything;
  `20261208000002_vendor_verification_handoff_table` creates `vendor_verification_handoffs`, the
  hashed, expiring, attempt-counted record behind the QR. All three were applied to the live Supabase
  database on 2026-12-08 and `prisma migrate status` reports the schema up to date. Their file headers
  still read "NOT APPLIED" because that was true when they were authored, and applied migrations are
  never edited.
- Courier verification and delivery migrations followed. `20261211000000_` adds the courier
  verification handoff and capture provenance; `20261212000000_`–`20261213000000_` add delivery
  person account management, driver account association, and courier verification skip;
  `20261213010000_delivery_pickup_tracking_disputes` is additive only (pickup confirmations,
  location pings, disputes, two nullable columns, enum values). It is reviewed in
  `docs/delivery/PHASE_8_ISOLATED_TESTING.md`, which records it as prepared and not yet applied at
  the time of writing — check `prisma migrate status` before deploying. Migration history drift
  against the live Supabase project is documented in `docs/delivery/IMPLEMENTATION_PREPARATION.md`
  and `docs/legal/PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md`; reconcile it deliberately rather
  than pushing a new migration.
- Two deployment notes that follow from them: `vercel-build` runs `prisma migrate deploy`, so an
  environment that has not seen those files applies them on its next build; and a `next dev` that was
  already running across an enum-adding migration keeps failing on the cached labels (`pg` caches enum
  values per pooled connection), which looks like a bad password until the dev server restarts.
- `NEXT_PUBLIC_SITE_URL` is also where a verification QR sends the phone. Set it to the public https
  origin: in production it outranks every request header, so a forged `Host` cannot steer a live code
  to another domain. If it is unset or loopback, the link is built from the host the request arrived
  at over https, and if neither gives a scannable origin the panel refuses to mint instead of
  publishing a URL no phone can open.

Set these Vercel environment variables (Production and Preview): the three Supabase keys,
`AUTH_SECRET`, `NEXT_PUBLIC_SITE_URL` (the deployed origin), and the environment-scoped LynxPay keys
(sandbox on Preview, live on Production). On serverless deployments also set `DELIVERY_CRON_SECRET`
(16+ chars) and schedule `GET /api/delivery/matching/cron` with it so offer expiry and re-offers
advance without an open dashboard; optionally set `DELIVERY_RATE_PER_KM_CENTS` and
`DELIVERY_MIN_FEE_CENTS`. For account verification and password recovery, add `SMTP_HOST`,
`SMTP_USER`, `SMTP_PASSWORD`, and optionally `SMTP_PORT`, `SMTP_SECURE`, and `EMAIL_FROM`. Payment
credentials are validated when a payment starts, not at build time, so a deployment without them
still serves the marketplace. `AUTH_URL` is optional on Vercel because Auth.js trusts the platform
host there; set it to the canonical origin if you serve the app from a custom domain through
another proxy. Local `DATABASE_URL`, `TEST_DATABASE_URL`, and the local `prisma dev` server are not
used in production.

Vercel's filesystem is ephemeral, so `.local/uploads` does not persist. Before enabling studio
uploads or seeding the hosted catalog, configure an S3-compatible bucket (the storage adapter
already has the S3 environment slots) or seed against persistent storage; otherwise demo images
served through `/media` return 404.

## Commands

| Command                            | Purpose                                  |
| ---------------------------------- | ---------------------------------------- |
| `npm run dev`                      | Start the development server             |
| `npm run build`                    | Production build                         |
| `npm start`                        | Serve the production build               |
| `npm run lint`                     | ESLint                                   |
| `npm run format`                   | Format with Prettier                     |
| `npm run format:check`             | Verify formatting                        |
| `npm run typecheck`                | TypeScript strict check                  |
| `npm run test`                     | Vitest unit and PostgreSQL integration   |
| `npm run test:e2e`                 | Playwright storefront and account flows  |
| `npm run test:responsive`          | Playwright width and layout audit        |
| `npm run db:generate`              | Generate the Prisma client               |
| `npm run db:migrate`               | Create and apply a development migration |
| `npm run db:deploy`                | Apply committed migrations in deployment |
| `npm run db:seed`                  | Seed demo accounts, studios, and catalog |
| `npm run db:studio`                | Open Prisma Studio                       |
| `npm run db:dev`                   | Run the local Prisma Postgres server     |
| `npm run admin:promote -- <email>` | Grant `ADMIN` to an existing account     |

## Project structure

```text
src/
  app/                 App Router routes and route groups — (storefront), (studio), (courier),
                       (auth), admin, /media, and the payment, seller, and courier document routes
  components/          ui primitives plus storefront, studio (vendor/), courier, delivery, account,
                       admin, auth, cart, checkout, legal, payments, wishlist, and mobile surfaces.
                       vendor/ holds the studio's own panels; vendors/ holds vendor-domain pieces
                       shared with admin and the buyer account page (status badge, department
                       picker, review actions); legal/ renders legal documents; delivery/ holds the
                       buyer, seller, courier, company, and admin delivery views;
                       mobile/ holds the one chrome every role's phone bars are painted from
  content/legal/       Server-only legal document registry, draft texts, and SHA-256 fingerprints
  features/account/    Buyer account queries and profile mutations
  features/admin/      Administrator list, export, and settings actions
  features/cart/       Guest and account carts, pricing summary, and cart actions
  features/catalog/    Catalog queries, search, new arrivals, money, validation, and studio/admin actions
  features/checkout/   Order placement, reservation release, order queries, and checkout UI
  features/delivery/   Courier onboarding, matching policy, status stages, performance, capture
                       surface, validation, and the delivery server actions
  features/identity/   Sign-up, sign-in, recovery, verification, and account queries
  features/legal/      Legal acceptance controls and actions
  features/payments/   Payment lifecycle, ledger, refunds, payouts, webhook handling, and actions
  features/vendors/    Onboarding steps and actions, admin review and appeals, studio queries, and the
                       overview figures
  features/wishlist/   Saved objects store
  i18n/                Locale config, dictionaries, formatters, and server/client providers
  generated/prisma/    Generated Prisma client (not committed)
  lib/config/          Validated environment configuration and the database URL resolver
  lib/logging/         Structured, redacting logger
  lib/react/           Realm-stable context factory (see Decisions and deviations)
  lib/security/        Redirect sanitizing and token format checks
  server/auth/         Auth.js configuration, social providers, sign-in codes, session helpers,
                       guards, and policies
  server/audit/        Vendor, product, department, payment, and delivery audit entries
  server/db/           Prisma client with the PostgreSQL driver adapter
  server/delivery/     Shipment state machine, server-side matching and background sweeper,
                       assignments, two-party pickup, completion OTP proofs, fee records, live
                       location, disputes, pricing, documents, notifications, and the authorization
                       matrix
  server/email/        Account email templates and the development outbox
  server/export/       CSV writers behind the admin and studio export routes
  server/legal/        Legal acceptance writer, role resolver, and document requirements
  server/payments/     Payment gateway boundary, LynxPay client, amounts, and signatures
  server/security/     Request-origin resolution, fixed-window rate limiting
  server/storage/      Object storage adapters, generated keys, and image validation
  server/vendors/      Private seller verification document storage and review decisions
  instrumentation.ts   Startup environment validation and in-process delivery matching sweeper
prisma/
  schema.prisma        Users, vendors, catalog, carts, orders, payments, ledger, payouts, shipments,
                       couriers, delivery companies, pickup confirmations, location pings, disputes,
                       notifications, documents, and legal acceptances
  migrations/          Committed migration history
scripts/               Database seed and administrator bootstrap scripts
public/images/demo/    Source photography copied into storage by the seed
tests/                 Vitest unit tests, the opt-in PostgreSQL integration gates, and Playwright
                       storefront, account, delivery, and responsive audits
docs/                  Product, architecture, security, legal, and phase specifications, including
                       the delivery specification in docs/delivery/
```

## Decisions and deviations

- **npm** is the package manager. The specification prefers pnpm when no convention exists, but
  pnpm is not installed in this environment; npm avoids adding global tooling. The lockfile is
  committed.
- **Prisma is pinned to 7.10.1.** The npm `latest` tag currently resolves to an 8.0 release
  candidate while the stable client is 7.10.1.
- **Auth.js v5 with a Credentials provider, plus Google when configured.** Credentials came first
  because the environment had no identity-provider credentials. Google is wired now and appears in the
  interface only when both `AUTH_GOOGLE_CLIENT_ID` and `AUTH_GOOGLE_CLIENT_SECRET` are set. A provider
  never grants access on its own: an emailed six-digit code has to pass first, so a Google account
  cannot claim a mailbox its owner cannot read. The session model is unchanged.
- **Sessions are JWTs, but authorization is read from PostgreSQL.** The session callback re-reads
  role, status, vendor status, and `sessionVersion` on every request. This keeps revocation and
  role changes immediate while avoiding a session table in this phase.
- **Authentication rate limits are in process memory.** They slow down credential stuffing in a
  single instance; a horizontally scaled deployment must move them to a shared store.
- **Account email uses SMTP with a development outbox fallback.** Verification and reset messages
  are sent through Nodemailer when `SMTP_*` credentials are configured. Without them, development
  writes owner-only files to `.local/mail-outbox/`, while production logs the missing configuration
  and sends nothing. Nodemailer 10 is pinned through npm `overrides`: Auth.js's optional email
  provider still declares a peer range of `^7 || ^8`, but the project does not use that provider and
  the older releases carry published advisories.
- **Catalog prices are integer cents in application code and `numeric` in PostgreSQL.** The Prisma
  schema stores `Decimal(12, 2)` with an explicit currency, and catalogue logic converts to integer
  cents before arithmetic so no floating point touches a price.
- **Variants are deferred.** Each object has one SKU and one stock count in this phase. The schema
  keeps stock on the product and history in `inventory_movements`; a variant model can be added
  later without changing the movement ledger's meaning.
- **Search is a SQL `contains` match on a normalized search column**, not PostgreSQL full-text
  search. The demo catalogue is small and this keeps ranking predictable; moving to `tsvector` and
  trigram indexes is a performance change, not a schema rewrite.
- **Image moderation is automatic and validation-based.** Accepted JPEG/PNG/WebP/GIF/AVIF/BMP files
  are auto-approved as `APPROVED`. A separate image moderation queue is not part of this phase.
- **New listings are reviewed; live edits are not.** A save that creates an object produces
  `PENDING_REVIEW` with no `publishedAt`, so nothing reaches the storefront until an administrator
  approves it in `/admin/products`; an administrator writing on the vendor's behalf publishes
  immediately, because that path already is the human decision. Editing an object that is already
  live updates the storefront row in place, a `PENDING_REVIEW` object cannot be edited until an
  administrator decides, and editing a `REJECTED` object returns it to `DRAFT` so resubmitting is a
  deliberate act. Tighter review belongs in this action, not in the storefront query.
- **Checkout is customer-only.** Vendor and administrator accounts keep operational roles and
  cannot place orders in this phase. Relax `canCheckout` when purchase policy is specified.
- **LynxPay is the only payment provider in this phase.** The catalogue moved from USD to TZS
  because LynxPay settles in Tanzanian shillings. The `PaymentGateway` interface keeps the provider
  behind one boundary, so a second provider needs an adapter plus status and amount mapping, not
  changes to checkout or the ledger.
- **The provider fee is charged on top of the order total.** LynxPay's request takes the merchant
  net and returns the gross customer charge plus fee. The customer pays the gross amount; the
  merchant ledger credits the order total, so vendor balances are not reduced by collection fees.
- **Commission is a configurable default, not business policy.** The platform keeps 1000 basis
  points under rule version `configurable-default-v1`. Arithmetic runs on integer cents with
  half-up rounding, and refunds allocate reversals by largest remainder. Both values are environment
  configuration until commission policy is decided.
- **Payment state advances only from verified provider evidence.** A hosted-page redirect, a
  client-supplied status, or an unsigned webhook never marks an order paid. Only a signature-verified
  webhook or an authenticated server-to-server status check does.
- **Payouts are manual records.** Administrators create, mark paid, and reconcile payouts in the
  dashboard; no disbursement API is integrated. Automated payouts can replace the manual step once
  transfer policy, KYC, and settlement timing are specified.
- **Reservations are released lazily.** Unpaid orders release their stock when an order page or
  checkout sweep runs. A production deployment should add a scheduled worker so abandoned
  reservations release even without traffic.
- **Guest carts are device-scoped and expire.** The database stores only a SHA-256 hash of the
  cart token; clearing cookies abandons the guest cart after its 30-day expiry.
- **The local Prisma dev server holds one database session.** Development therefore caps the
  driver pool at one connection in [src/server/db/client.ts](src/server/db/client.ts); deployed
  PostgreSQL uses the driver default. This workaround disappears once a normal PostgreSQL
  instance replaces `prisma dev`.
- **Motion is limited to entrance reveals and hover transitions.** No 3D is used yet; a selective
  3D moment can be evaluated later without changing this stack.
- **React contexts are created through `createRealmContext()`, never a bare `createContext()` at
  module scope.** Turbopack dev re-evaluates shared client modules into several instances inside one
  realm, so a per-instance context leaves the provider and its consumers holding different objects and
  `useI18n`/`useToast`/`useWishlist`/`useDelivery` throw during server rendering. The registry keeps one
  identity per realm; the guard hooks still throw when a provider is genuinely missing.
- **The studio overview reports gross order value only.** Commission, net revenue, and payout figures
  are unresolved business policy, so the dashboard shows what the order rows actually contain,
  excludes unpaid and cancelled orders from both the totals and the chart, names a mixed-currency
  window instead of dropping the lines silently, and links to Earnings for anything that needs a
  policy decision.
- **Next.js Cache Components** are enabled, matching the Next 16 scaffold. Route handlers remain
  request-time unless explicitly cached.
- **The Content Security Policy is report-only.** A nonce-based enforced policy is a Phase 9
  release requirement.
- **The local Prisma Postgres server is development-only.** Production requires a managed or
  self-hosted PostgreSQL instance with backups and restore testing.
- **Legal documents are working drafts, and publication is not an app action.** The registry in
  `src/content/legal/registry.ts` is the single source of truth for code, slug, version, roles, and
  fingerprint, and every entry is a draft. Acceptance evidence code exists but skips any document
  that is not `PUBLISHED`, and the forms receive no acceptance controls until publication. Counsel
  completing the framework review is what makes a document effective, not a deployment.
- **The delivery fee is paid directly to the courier.** Checkout stores the quoted fee as
  `orders.shippingTotal`, but `orders.total` is only the product subtotal charged through LynxPay.
  The courier collects the fee on arrival and records it in `delivery_fee_records`; SupplyHub never
  settles it, so the fee is excluded from commission, vendor settlement, and the payment ledger.
- **Distance-based delivery pricing is a configurable default.** The quote is a server-side
  great-circle distance from the buyer's shared coordinates to each studio's stored coordinates,
  multiplied by `DELIVERY_RATE_PER_KM_CENTS` (default TZS 200/km) with a `DELIVERY_MIN_FEE_CENTS`
  floor (default TZS 500). This is configuration, not settled business policy; persisted zone or
  pricing-rule tables and weight-based pricing are not built.
- **Independent-driver matching is server-side and one driver at a time.** A matchable shipment
  offers the nearest eligible independent driver a 20-second PENDING assignment; accept, decline,
  and expiry are conditional writes, and a passed offer goes to the next ranked driver through the
  distance ring ladder. Sellers never select an independent driver, and seller-managed delivery
  people stay a separate, seller-approved flow. Advancement runs from an in-process sweeper on
  long-lived Node servers and the secret-guarded cron route on serverless — never decided by a
  browser clock.
- **Live tracking uses only real reported GPS fixes.** Courier positions arrive through the
  authenticated location endpoint, are stored as `shipment_location_pings` plus the latest fix on
  the courier profile, are pruned after the retention window, and are not read once a shipment is
  closed. No coordinate, ETA, or status event is invented when none was reported.
- **Courier verification captures carry provenance.** Documents and the live selfie are tied to
  the device surface that captured them, the desktop→phone handoff token is single-use and hashed,
  and a selfie deferral is an explicit, audited decision rather than a missing file. The
  administrator's review decision remains the only approval; an approval can be withdrawn while
  keeping the documents on file and preserving the earlier decision in the audit entry.
- **Studio sales receipts are a seller record, not a fiscal document.** `/vendor/receipts` prints
  to PDF from the order and ledger rows and never presents itself as an official TRA fiscal receipt.
- **Open Phase 9 release items.** The Content Security Policy is report-only; auth and payment rate
  limits are in process memory (a shared store is needed for multiple instances); expired stock
  reservations release lazily without a scheduled worker; Vercel needs an S3-compatible bucket
  because `.local/uploads` is ephemeral; and migration-history drift against the live Supabase
  project must be reconciled before applying new migrations.

## Security baseline

- Strict server-side environment validation fails closed at startup.
- Structured logs redact credentials, session data, and common personal data.
- Security headers include frame denial, MIME sniffing protection, a restrictive permissions
  policy, and HSTS in production.
- Health responses are `no-store` and never expose database error details.
- Passwords use Argon2id; sign-in spends the same work on unknown emails to avoid user enumeration.
- Verification and reset tokens are single-use, expire, and are stored only as hashes. Password
  resets revoke every other session.
- Every protected page and mutation calls a server-side guard. Client-supplied roles, vendor IDs,
  and statuses are never trusted.
- Catalog mutations resolve the studio from the session, never from the form, and re-check product
  ownership before writes. Uploaded files are validated by magic bytes, size-capped, and stored
  under server-generated keys; the media route serves only known image extensions and rejects
  traversal.
- Seller verification and courier documents are private by construction: validated by magic bytes and
  size before storage, keyed under the session's own vendor or courier id, and streamed only through
  an authenticated route that refuses another owner. Neither reaches a public URL nor the
  service-worker cache.
- Delivery handover codes and social sign-in codes are stored as salted SHA-256 hashes with a
  ten-minute TTL, a small attempt budget, and an hourly send limit. The plain value is never
  persisted and never logged.
- Cart and checkout are server-authoritative: the browser sends only product IDs, quantities, and a
  delivery address. Prices, stock, currency, and totals are re-read from PostgreSQL in a locked
  transaction, and conditional stock updates prevent overselling under concurrency.
- Payment amounts are re-derived from the stored order and vendor orders, never from the request.
  Every attempt has a unique idempotency key, every provider payment ID and webhook delivery is
  unique, and state changes run inside a transaction that re-checks the current status.
- The LynxPay webhook verifies an HMAC over the raw body and timestamp before parsing, enforces a
  bounded replay window, accepts a previous secret only during rotation, caps the request size, and
  records deliveries so replays cannot double-apply. Rejected requests return a status code without
  echoing provider or personal data.
- Provider API keys and webhook secrets are read only through `getServerEnv()`; the hosted checkout
  URL is rejected unless it is HTTPS on `lynxpay.africa`. Payment initiation and status polling are
  rate limited per customer.
- Commission, refund, and payout amounts are computed on the server from integer money and written
  as append-only ledger entries. Administrators reconcile against the ledger, and the dashboards
  flag rows whose customer charge, provider fee, refunds, and ledger net do not add up.
- Redirect targets from `next` parameters pass through `safeNextPath`, and forms use server actions
  with Auth.js cookie protections.
