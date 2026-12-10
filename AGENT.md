# Instructions for the Coding Agent

## Mission

Build SupplyHub as a production-minded, visually distinctive
multi-vendor marketplace and installable PWA. Follow this file and the
documents in `/docs` as project requirements.

## Before making changes

1.  Inspect the repository tree, package manager, installed
    dependencies, current pages, routes, schema, environment
    configuration, and existing functionality.
2.  Report a short implementation plan and identify any destructive or
    breaking changes before performing them.
3.  Reuse existing working code where sensible. Do not recreate the
    project from scratch merely because the existing structure differs
    from an example.
4.  Verify framework and library APIs against current official
    documentation when needed.

## Engineering standards

- Use TypeScript in strict mode. Avoid `any`; explain unavoidable
  exceptions.
- Prefer small, cohesive components and server-side data access. Keep
  business logic out of presentation components.
- Use a clear modular structure: features, components, server
  services, validation schemas, database access and tests.
- Use server components by default in Next.js; add client components
  only for interaction, browser APIs or local state.
- Validate all untrusted input on the server with Zod or an equivalent
  schema.
- Use parameterized ORM queries. Never concatenate untrusted input
  into SQL.
- Use database migrations. Do not rely on manual production schema
  changes.
- Keep secrets in environment variables. Never print, commit or expose
  secret values.
- Handle loading, empty, error, success, disabled and
  permission-denied states.
- Use accessible semantic HTML, keyboard support, visible focus,
  useful labels and sufficient contrast.
- Use Tailwind design tokens and shared components rather than
  scattered arbitrary values.
- Avoid excessive dependencies, duplicate icon systems, needless
  abstraction and premature microservices.
- Do not use emoji as a substitute for the professional icon system.
- Do not use large 3D scenes, video backgrounds or heavy animation as
  the default. Progressive enhancement and performance take priority.
- Never use `dangerouslySetInnerHTML` with untrusted content.
- Never trust prices, totals, roles, vendor IDs, payment status or
  inventory quantities supplied by the browser.

## Visual quality gate

Every user-facing page must feel like part of one intentional product: -
consistent spacing, typography, color, borders, shadows, radii and
motion; - responsive layouts at narrow mobile, tablet, laptop and wide
desktop widths; - clear hierarchy and strong product photography; -
polished skeletons, empty states, form feedback, toasts and error
states; - restrained motion with reduced-motion support; - no broken
images, horizontal overflow, placeholder links or dead buttons.

Do not make every card glassmorphic or gradient-heavy. Use visual
effects selectively and keep product imagery and content readable.

## Security and marketplace invariants

- Enforce role and resource ownership on the server for every
  protected action.
- Vendors can manage only their own store, products, inventory, vendor
  orders and permitted reports.
- Customers can access only their own private profile, addresses and
  orders.
- Admin actions require explicit authorization and should be
  auditable.
- Calculate prices, discounts, commissions, tax and totals on the
  server using decimal-safe arithmetic.
- Snapshot unit price, product name/SKU and vendor association into
  order items at purchase time.
- Use database transactions for checkout and inventory mutations.
- Treat payment provider webhooks as untrusted until signature and
  event validity are verified; make handlers idempotent.
- Never store raw card details.
- Apply rate limits and abuse controls to authentication, checkout,
  reviews, uploads and sensitive endpoints.

## Workflow for each task

1.  Identify acceptance criteria and relevant files.
2.  Implement the smallest complete vertical slice.
3.  Add or update validation, authorization, error handling and tests.
4.  Run formatting, lint, type checking, unit tests and relevant
    end-to-end tests.
5.  Inspect the actual UI at mobile and desktop widths when a visual
    page changes.
6.  Summarize files changed, behavior implemented, checks run, results,
    and remaining risks.
7.  If a check cannot run, state that clearly. Never fabricate test
    results.

## Do not

- Do not implement every feature in one enormous change.
- Do not introduce a second ORM or authentication provider without
  approval.
- Do not silently delete data, overwrite user work, or reset the
  database.
- Do not use production credentials in local development.
- Do not mark unfinished payment, payout, security or PWA behavior as
  production-ready.
- Do not make fake claims about payment, email, shipment or
  installation success.

## Source-of-truth order

1.  Explicit user decisions in the current conversation.
2.  This `AGENT.md`.
3.  Requirements in `/docs`.
4.  Existing repository conventions, where not in conflict.
5.  Agent judgment, documented when consequential.
