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
- The seller dashboard opens only when `vendor.verificationStatus === "APPROVED"`. A submitted
  pack shows `/vendor/onboarding/review`; a rejected pack shows the reason on `/vendor`.
  `requireApprovedVendor()` is the gate for every studio page.
- A seller-created product lands in `PENDING_REVIEW` (no `publishedAt`) and is invisible on the
  storefront until an administrator approves it in `/admin/products`. Administrators writing on
  behalf of a vendor still publish instantly. Legacy `DRAFT`/`REJECTED` objects can be
  self-published or deleted; any live object can be archived.
- Private seller documents mirror the courier mechanism: same content-type, size and magic-byte
  rules (`src/features/delivery/document-rules.ts`), a `vendor-documents/<vendorId>/<uuid>.<ext>`
  key, rows in `vendor_documents`, and serving only through the authenticated private media route.
  Never a public URL, never a service-worker cache.
- The studio mobile bar is Overview / Products / Orders / Settings plus a More sheet
  (`src/components/vendor/studio-nav.tsx`); `studioBottomTabs` and `studioMobileTabs` are the
  approved split. It renders below `lg`, not `md`.
- The storefront home shows new arrivals filtered by today / this week / this month
  (`src/features/catalog/new-arrivals.ts`, calendar windows on `publishedAt`).
- The studio shell has a Sign out button and renders only studio navigation — no buyer bottom nav.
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
