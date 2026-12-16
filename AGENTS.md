<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# SupplyHub Agent Guide

SupplyHub is a multi-vendor marketplace. The authoritative product, architecture, security, and
phase requirements live in `docs/`. Read `docs/07-development-phases.md` and
`docs/08-security.md` before making changes, and respect phase gates.

## Current platform behavior

- Seller onboarding is a four-step sequence — create account, company details, shop details,
  verification (`src/features/vendors/onboarding.ts`). Step completion is derived only from the
  `companyCompletedAt` / `shopCompletedAt` / `verificationSubmittedAt` columns on `vendors`, and
  `requireOnboardingAccess()` in `src/server/auth/guards.ts` refuses a skipped step server-side.
  Company and shop details no longer live as nested panels inside `vendor/settings`.
- The seller studio is readable before approval. `/vendor` (Overview), `vendor/products`, `vendor/orders`
  and `vendor/more` use `requireVendorStudioRead()`, which admits any non-suspended shop and returns
  `canTrade` (`status === "APPROVED"` **and** `verificationStatus === "APPROVED"`); a locked shop sees
  the read-only overview instead of the trading panels. Every mutation still calls
  `requireApprovedVendor()` or `isVerifiedSeller()` — product detail and new listing, order detail and
  status changes, earnings, settings, deliveries, couriers, exports — so a read door can never become
  a trading one. Only a suspended shop is bounced out of the studio, and `/vendor` is where it is told.
- Seller verification has named states — `NOT_SUBMITTED`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`,
  `RESUBMISSION_REQUIRED` — read together with `vendors.status` through `src/features/vendors/verification.ts`,
  which still tolerates the legacy `PENDING` / `SUBMITTED` rows an un-migrated database holds. Captures
  are saved one at a time by `POST /api/vendor/onboarding/verification/documents`; the desktop→phone
  face-capture link is a single-use hashed token in `vendor_verification_handoffs`. All three
  `20261208*` migrations are **applied to the live database** (2026-12-08, `prisma migrate status`
  clean), so the QR panel issues real links. Their file headers still say "NOT APPLIED" — that is the
  state at authoring time, and applied migrations are never edited, so leave them.
- Whether a shop may be opened is one rule, not two: `evaluateApprovalReadiness()` in
  `src/features/vendors/verification.ts` is what `reviewVendorApplicationAction` enforces **and** what
  both admin screens (`/admin/vendors`, `/admin/vendors/[vendorId]`) hand to `VendorReviewActions` as
  `documents` / `approvalBlocked`. A pack is approvable when every mandatory slot — front, licence,
  face, plus the back when the front is an image — holds a live (`deletedAt: null`) capture that is
  `PENDING` **or** `APPROVED`, newest row per slot. Counting only undecided rows used to make a pack
  an administrator had already ticked through look document-less and unapprovable, with the seller's
  uploads frozen and resubmission filtered to `PENDING` rows; so `requestVendorResubmission` may send
  back any live capture of the shop, and no per-document decision opens the studio by itself. Never
  reintroduce a second readiness calculation in a page or an action.
- A handoff QR never carries the host a request happened to name. `scannableOrigin()` in
  `src/server/security/request-origin.ts` resolves it: in production only the configured
  `NEXT_PUBLIC_SITE_URL` is ever a link (a forged `Host` must not mail a live code to an
  attacker's domain, and an unconfigured production shows no link at all); in development a
  loopback tab is replaced by this machine's LAN address, because a phone reads `localhost` as
  itself and reports
  "server is not available". Unresolvable origin means no link is shown at all. `tests/unit/handoff-origin.test.ts`
  pins both halves. A scanned token is spent by the render that shows the answer and leaves the
  address bar through `ClearHandoffParam` (`replaceState`), not a redirect — a redirect is a second
  full render on the phone. `/verify-sign-in` accepts `?next=` and carries it through the OTP form,
  so a pending social session does not eat the code; `ScrubHandoffNext` then drops a handoff-carrying
  `next` from the auth pages' history entry, leaving every other return path in place.
- Dev-only, but it decides whether a phone works: `next dev` serves its client runtime only to
  hostnames in `allowedDevOrigins`, so an unlisted LAN or tunnel host paints HTML that never
  hydrates — no button responds. `next.config.ts` discovers the machine's addresses at start
  (`src/lib/security/network-address.ts`) and adds them, plus anything in `DEV_ALLOWED_ORIGINS`
  (hostnames only). A new IP needs a dev-server restart, because the config is read once.
- A page that needs the camera must be listed in `CAMERA_ROUTES` in `next.config.ts`. Every other
  route is served `Permissions-Policy: camera=()`, and Chrome then rejects `getUserMedia` with
  `NotAllowedError` before any application code runs — the seller or courier just sees "camera
  blocked". `tests/unit/camera-permission-policy.test.ts` pins both halves of that split.
- A seller-created product lands in `PENDING_REVIEW` (no `publishedAt`) and is invisible on the
  storefront until an administrator approves it in `/admin/products`. Administrators writing on
  behalf of a vendor still publish instantly. Legacy `DRAFT`/`REJECTED` objects can be
  self-published or deleted; any live object can be archived.
- Private seller documents mirror the courier mechanism: same content-type, size and magic-byte
  rules (`src/features/delivery/document-rules.ts`), a `vendor-documents/<vendorId>/<uuid>.<ext>`
  key, rows in `vendor_documents`, and serving only through the authenticated private media route.
  Never a public URL, never a service-worker cache.
- Seller-managed delivery persons are real accounts, not invitations: the seller's "Add delivery
  person" (`src/server/delivery/seller-couriers.ts`) creates the user with **no password** and
  `courier_profiles.vendor_id` stays `NULL` until the driver's one-time activation link
  (`/courier/activate/[token]`, hashed 72h `DRIVER_ACTIVATION` token) consents and stamps it;
  `courier_vendor_links` carries the claim meanwhile (`PENDING_ACTIVATION` → `ACTIVE`/`CANCELLED`).
  The seller's approval (`setManagedCourierStatus`) is the only gate — never admin — and
  `evaluateSellerManagedApprovalDocuments` wants NIDA + selfie only. Private document reads admit
  the owning seller through live link claims in `canReadPrivateDocument`
  (`tests/unit/delivery-authorization.test.ts`); a cancelled claim reads nothing.
- SupplyHub courier shipments are matched by the server, one driver at a time. When a
  `SUPPLYHUB_COURIER` shipment reaches `READY_FOR_PICKUP`, `startMatching()` in
  `src/server/delivery/matching.ts` ranks approved, online, free independent drivers
  (`vendorId: null`) by distance to the pickup point through the ring ladder in
  `src/features/delivery/matching-policy.ts` and creates a normal `PENDING` assignment with
  `assignedById: null` and `expiresAt = now + 20s` — the offer the courier dashboard already
  renders. The expiry is enforced by `acceptAssignment()`; a decline (and a lapsed offer, via
  `tickMatching()`/`tickShipmentMatching()` driven by the seller panel poll and the courier
  heartbeat) hands the shipment to the next ranked driver, and an empty board sends the seller
  a `shipment.no_driver` notice plus a `matching_exhausted` audit entry. The seller never picks
  an independent driver: `offerAssignment({ sellerInitiated: true })` refuses
  `SUPPLYHUB_COURIER` shipments and non-owned couriers, and the vendor page only offers the
  seller's own managed delivery persons, plus the independent pool on `SELLER` shipments.
  Self-pickup/seller-delivered shipments never enter matching. The countdown components only
  display the server clock; never let a browser decide that an offer stands. Advancement is not
  tied to any open tab: `instrumentation.ts` starts an in-process sweeper
  (`src/server/delivery/matching-background.ts`) on long-lived Node servers, and serverless
  deployments call the secret-guarded `GET /api/delivery/matching/cron`
  (`DELIVERY_CRON_SECRET`; the route is inert without it). The seller-panel poll and courier
  heartbeat remain only as extra sweep triggers. Because the delivery fee is collected by the
  courier from the buyer, `orders.total` is the product money charged through LynxPay and
  `orders.shippingTotal` is the expected fee recorded for the shipment; commission and seller
  settlement are computed from vendor subtotals, so no fee reaches them.
- The studio navigation is one table in `src/components/vendor/studio-tabs.ts`, read by all three views of
  it: `studioSidebarTabs` is the desktop floating rail (Dashboard, Products, Orders, Deliveries, My Drivers,
  Earnings, Sales Receipts, Settings), `studioDockTabs` is the phone bar — Home / Products / Orders /
  Deliveries / More — and `studioMoreNavTabs` plus `studioShopProfileTab` are what the More sheet carries.
  A destination added to the table appears in the rail, and in the More sheet unless it is marked
  `inDock`. It renders below `lg`, not `md`.
- Sign-out is `POST /api/auth/sign-out` — a route handler, not a server action. Controls post a real
  `<form method="post">` there (so an un-hydrated device still works); `useSignOut` posts it with `fetch`
  and `redirect: "manual"` and then moves the client router, because a server action that redirects
  answers the click with a rendered home page and the screen sits unchanged for seconds. A row inside a
  Radix menu must own its form and call `requestSubmit()` on select — a menu item cancels the selecting
  click, so a `type="submit"` button inside one silently does nothing. `SignOutButton` and
  `SignOutMenuItem` are the only sign-out controls, for every role.
- The phone's selfie reaches the desktop by itself: `useSelfieWatch` polls
  `GET /api/vendor/onboarding/verification/status` (`private, no-store`) while a handoff is outstanding,
  and all scheduling lives in the pure `decideWatchTick()` in `src/features/vendors/capture-watch.ts`.
  Never let the poll cache, never let it keep running after the capture lands, and never make the seller
  refresh or press a "check again" button as the only way forward.
- The storefront home shows new arrivals filtered by today / this week / this month
  (`src/features/catalog/new-arrivals.ts`, calendar windows on `publishedAt`).
- The studio shell has a Sign out button and renders only studio navigation — no buyer bottom nav.
- Every mobile bar is painted by `src/components/mobile/mobile-chrome.tsx` (`MobileDock`, `MobileDockTab`,
  `MOBILE_PANEL*`) and answers the scroll through the single shared `useScrollTuck()` hook in
  `src/components/mobile/`. The five docks are `storefront`, `account`, `studio`, `courier` and `admin` —
  no role may hand-roll a fourth bar style, and no role subscribes to scroll on its own. The rule is
  direction-based: going deeper into the page brings the bar back and it stays, turning around and scrolling
  up tucks it away until the direction reverses, and the top of a page always shows it. The translate is
  `100% + 0.75rem + env(safe-area-inset-bottom)` (height *plus* the bottom gap, or a navy sliver stays on
  screen), it lives on the panel and never on the pinned `nav` (a transformed `fixed` box becomes its own
  backdrop root), and a hidden dock is both `pointer-events-none` and `inert`. A dock that holds an overlay
  open passes `tucked={tucked && !open}`. Desktop markup must not change.
  `docs/11-mobile-navigation-and-responsive-standard.md` is the contract;
  `tests/unit/dock-scroll-tuck.test.tsx` pins it on all five docks through their real components.
- The UI ships in five locales (en, sw, ar, zh, fr). Server components use `getServerI18n()`; client
  components use `useI18n()` / `useT()`. The locale persists in a cookie + localStorage with no URL
  routing. `getServerLocale()` resolves cookie → `Accept-Language` → default, and the root layout
  renders `<html lang>`/`dir` from it and seeds `I18nProvider` with the same locale and dictionary —
  there is deliberately no inline `<head>` bootstrap script, and the root layout is `instant = false`
  because of it. Never reintroduce a client-side locale flip.
- React contexts are created with `createRealmContext()` (`src/lib/react/realm-context.ts`), never a
  bare `createContext()` at module scope. Turbopack dev re-evaluates shared client modules into
  several instances inside one realm, so a per-instance context leaves the provider and its consumers
  holding different objects — `useI18n`/`useToast`/`useWishlist`/`useDelivery` then throw during SSR and
  Next logs "Switched to client rendering because the server rendering errored". Keep the guard hooks
  throwing on a missing provider; the realm registry is what makes that failure impossible.

## Commands

```bash
npm run dev            # development server
npm run build          # production build
npm run lint           # ESLint
npm run format:check   # Prettier check
npm run typecheck      # tsc --noEmit
npm run test           # Vitest
npm run db:migrate     # Prisma migration (development)
npm run db:deploy      # apply migrations (deployment)
```

Run `format:check`, `lint`, `typecheck`, `test`, and `build` before reporting work complete.

## Non-negotiable rules

- Use npm and commit `package-lock.json`. Do not introduce pnpm, Yarn, Bun, or a second ORM.
- Keep TypeScript strict. Do not use `any` without a documented reason.
- Default to server components. Add `"use client"` only where browser APIs or interactivity
  require it.
- Keep one mobile navigation system: paint every phone bar from `src/components/mobile/` and let
  `useScrollTuck()` decide when it is away. No dock of its own, no second scroll listener, no scroll-jacking
  or per-scroll re-render, and no bar that stays interactive while hidden.
- Enforce authorization on the server for every protected read and mutation. Never trust a role,
  vendor ID, price, status, or total supplied by the client.
- Validate all untrusted input with Zod at the server boundary.
- Store money as PostgreSQL `numeric` via Prisma `Decimal`; never use floating point. Store
  currency explicitly.
- Keep Prisma pinned to 7.10.1 until an approved upgrade. The `latest` tag is an 8.0 release
  candidate.
- Access server secrets only through `getServerEnv()` in `src/lib/config/env.ts`. Never expose
  secrets or private data to the client or service-worker caches.
- Use `src/lib/logging/logger.ts` for structured logs. Never log credentials, tokens, payment
  data, or unnecessary personal information.
- Do not invent business policy. Currency, tax, shipping, commission, refunds, and vendor
  verification remain unresolved in `docs/01-product-vision.md`; use clearly marked configurable
  defaults.
- Do not add a second animation library, authentication library, or UI kit. Motion for React,
  Lucide, and accessible Radix/shadcn primitives are the approved choices when their phase
  begins.
- Route user-facing strings through the i18n dictionaries in `src/i18n/messages/`. Add every new key
  to all five locales; `tests/unit/i18n.test.ts` fails on key parity. Do not hardcode English in UI.
- Keep PWA caching to public, versioned assets and explicitly reviewed catalog responses. Never
  cache authenticated, checkout, payment, vendor, admin, or order responses.
- Record migrations in `prisma/migrations`; never edit applied migrations.
