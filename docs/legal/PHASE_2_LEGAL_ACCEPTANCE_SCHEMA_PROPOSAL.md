# SupplyHub Legal Acceptance Backend — Phase 2 / Step 1: Schema Design & Architecture Review (rev 1.4)

**Status: PROPOSAL ONLY. No schema, code, migration or database change has been made.**
**Amended 2026-12-16:** every reference below to `DELIVERY_COMPANY`, `delivery_companies` or `delivery_company_drivers` is historical (written against the schema of 2026-12-11). The Delivery Company concept was withdrawn and removed from the schema, code and both databases by migration `20261216000000_remove_delivery_company`; only `ADMIN` remains a role with no legal capacity.
**Prepared: 2026-12-11 (rev 1). Revised: 2026-12-11 (rev 1.1 — deletion/evidence correction and the migration HARD BLOCKER; rev 1.2 — the final database-integrity decision, §6.7; rev 1.3 — two guardrail defects corrected, §6.8 and §7; rev 1.4 — one row-locking statement in rev 1.3 corrected against the actual `users` schema, §6.8.4). See §17.**
**Repository state at inspection: branch `main`, `HEAD` `7a999e5`, 68 porcelain paths — the 67 pre-existing dirty paths preserved untouched, plus this untracked proposal file.**
**Rev 1.1 opened source files to re-verify the deletion and presentation paths. Rev 1.2 read this file, the repository's own schema and the PostgreSQL documentation, and nothing else. Rev 1.3 read the same three things, plus three repository source files named in §1. Rev 1.4 read the `User` model, the init migration's index DDL plus every migration's `users` index/foreign-key lines, the admin email-edit action and the other `user.update` call sites, and §13.3.2 of the manual again. No revision made a database connection or executed a database command; every live-database finding below is a recorded rev 1 result.**

---

## 0. Executive summary

SupplyHub has a Legal Center with eight drafted documents and a fingerprinting mechanism, and **no place to record that anyone agreed to any of them**. That gap is stated out loud in the drafts themselves — `src/content/legal/terms-of-service.en.ts:73` says "SupplyHub does not yet record acceptances", and the registry lists a ninth, undrafted document whose blocker is exactly this mechanism (`src/content/legal/registry.ts:170-178`).

The current architecture supports the proposed design well. Everything needed already exists as a precedent:

- a **server-only document registry** that is the single source of truth for `code`, `version`, `status`, `appliesTo` and `fingerprint`;
- a **server-only SHA-256 fingerprint** of the canonical body, which a browser cannot compute or influence;
- an **immutable-evidence house pattern** — `CommissionRule.version` + `CommissionLedger` snapshots with `onDelete: Restrict` and a unique `entry_key`;
- **database-level guardrail triggers already live in production** (`courier_applications_no_self_review` and two siblings, verified on the live database);
- a canonical audit writer that always runs **inside the same transaction** as the business mutation.

The proposal is **one table (`legal_acceptances`) that declares no foreign key, plus three enum types plus two `AuditAction` labels**, guarded by **four database triggers built on two functions** (§7, §6.8). No second "document version" table is proposed, for reasons given in §5, and no constraint-level relationship to `users` is proposed either — §6.7 records why the nullable link rev 1.1 added was removed rather than guarded.

The one finding that changes the shape of the work: **every document is `DRAFT_UNPUBLISHED`, and nothing in the app can flip that** (`registry.ts:200-201`). If the acceptance service refuses to record an acceptance against a non-`PUBLISHED` document — which §8 argues it must — then the backend can be built and tested end to end while remaining **inert until counsel completes the framework's §XIII review**. That is the safest possible rollout order, and it is the recommended gate.

Three things in the existing system constrain this design. Rev 1.1 resolved the second and rev 1.2 closed it, the first is elevated to a hard blocker, and the third stands as it was:

1. **HARD BLOCKER — the migration history does not describe the live database.** 24 local migration folders against 28 `_prisma_migrations` rows including 3 rolled-back entries, one applied row with no folder and no matching column, and one migration whose own header says it was never executed while its triggers are verifiably live (§13.2 records the exact findings). Until that history is reconciled and independently verified, `prisma migrate deploy`, `prisma db push` and a new migration are **all unsafe**, and this proposal must not advance to its migration stage. Reconciliation is a **separate, explicitly authorised, read-only investigation** — not part of Step 1, Step 1.1, or Step 2 (see §13.0 and §14 R9).
2. **Account deletion versus immutable evidence — resolved in rev 1.1, closed in rev 1.2.** `deleteAdminUserAction` hard-deletes `users` rows, so the `ON DELETE RESTRICT` foreign key originally proposed here would have turned ordinary admin deletions into failures and invited a `CASCADE` "fix" that silently destroys legal evidence. Rev 1.1 split *identity of the subject* from *link to the live account*: a permanent, non-foreign-key `subject_reference` carries the evidence, and a nullable `user_id` FK with `ON DELETE SET NULL` links to the live account. **Rev 1.2 removes that second column.** PostgreSQL carries out a referential `SET NULL` as an *ordinary* `UPDATE` on the referencing table and gives a trigger no documented way to tell it apart from a hand-written one, so a nullable FK column that must stay writable for the deletion flow cannot be made immutable — only narrower (§6.7). With no foreign key in either direction, no referential action can ever touch a row of this table, so the immutability trigger needs no exception and becomes unconditional. **The existing deletion code still needs no change, no acceptance row is deleted or altered as a side effect, and every admin deletion continues to succeed** (§6). What this document deliberately does **not** decide is retention and erasure policy — how long evidence outlives an account, and whether an erasure request overrides that — which remain explicit business and legal approvals (§6.5, §14 R13).
3. **The two existing "consent" checkboxes are document-accuracy declarations, not agreements to terms** — their label text is quoted verbatim in §3.4 — and buyer and social registration have no terms control at all (§3.5). Rev 1.1 adds the presentation-and-evidence workflow that makes an acceptance defensible rather than a bare tick (§8.5).

**Rev 1.3 corrected two defects in rev 1.2's own guardrails**, both found by reading the trigger design against the PostgreSQL manual, both recorded in §6.8:

1. **`TRUNCATE` walked past the mutation guards.** *"TRUNCATE will not fire any `ON DELETE` triggers that might exist for the tables. But it will fire `ON TRUNCATE` triggers"*, and a TRUNCATE trigger *"though only `FOR EACH STATEMENT`"* — so rev 1.2's row-level `BEFORE UPDATE`/`BEFORE DELETE` pair could be bypassed by a single bulk statement. A fourth, statement-level `BEFORE TRUNCATE` guard closes it (§6.8.1, §7).
2. **The insert-time existence check read `users` without a lock.** It could pass while a concurrent admin deletion was removing the account it named, because a plain `SELECT` takes no row lock; the guard now takes the row-level lock PostgreSQL documents as conflicting with `DELETE` and with a key-column update, but not with an ordinary non-key profile update (§6.8.2, §7). **Rev 1.4 corrected one clause of that sentence:** rev 1.3 counted `users.email` among the non-key writes, and it is not one — it has a qualifying unique index, so an email edit *does* collide with the guard. That changes a contention claim, not the design or its correctness (§6.8.4).

Neither correction revisits the Option A/B/C decision: rev 1.2's no-foreign-key design stands unchanged, and rev 1.3 adds no table, no column, no relationship and no new field to the model. What rev 1.3 also fixes in words is the **ceiling** of the technique — an actor who can drop, disable or run in `replica` mode gets past all four triggers, and nothing in this design is, or is described as, tamper-proof or WORM storage (§6.8.3, R15).

---

## 1. Inspection record (what was actually read)

All findings in this document come from files opened in this session or, for rev 1 only, from read-only queries against the live database. Nothing was inferred from the earlier Phase 1 notes; one carried-over assumption was disproved (§3.6). **Rev 1.1 added no database access of any kind**: it re-read `src/features/admin/actions.ts`, `prisma/schema.prisma`, `src/server/auth/config.ts`, the legal registry, the document-view component and the two consent dictionaries, and reused the rev 1 query results below unchanged. **Rev 1.2 also added no database access:** it re-grepped every `onDelete` edge in `prisma/schema.prisma` (`SetNull`, `Cascade`, `NoAction`, `SetDefault`; the `Restrict` set is rev 1.1's) to establish §6.7's precedent finding, and consulted the PostgreSQL documentation for referential-action and trigger behaviour. **Rev 1.3 added no database access either:** it read ten PostgreSQL manual pages (listed below), re-read `src/features/admin/actions.ts` and `src/features/checkout/service.ts` for the deletion ordering and the repository's own row-locking precedent, re-read the `User` model for its key columns, and grepped the repository for `TRUNCATE` and for any explicit transaction isolation level.

**PostgreSQL documentation read in rev 1.2 (no connection, no query — §6.7 quotes the load-bearing sentences):**

- *Constraints* — *Check Constraints* and *Foreign Keys* (`ddl-constraints.html`, §5.5.1 and §5.5.5): referential actions, `RESTRICT` versus `NO ACTION`, `ON UPDATE CASCADE`, the rule that constraints are still observed during a referential action, the documented fit of `SET NULL` for optional information, and the prohibition on a `CHECK` that references other rows or tables (with the insert-time trigger it prescribes instead).
- *Chapter 37.1, Overview of Trigger Behavior* (`trigger-definition.html`): referential actions are "performed via ordinary SQL `UPDATE` or `DELETE` commands on the referencing table", existing triggers on that table "will be fired for those changes", and "if such a trigger modifies or blocks the effect of one of these commands, the end result could be to break referential integrity".
- *Chapter 37.2, Visibility of Data Changes* (`trigger-datachanges.html`): what a row-level `BEFORE`/`AFTER` trigger can and cannot see, and that intra-command row ordering "is not in general predictable".
- *Section 41.10.1, Triggers on Data Changes* (`plpgsql-trigger.html`): the complete list of PL/pgSQL trigger variables, which is the basis for the limitation statement in §6.7.

**PostgreSQL documentation read in rev 1.3 (again no connection and no query — §6.8 and §7 quote the load-bearing sentences). All ten pages are the PostgreSQL 19 (`docs/current`) manual, fetched 2026-12-11:**

- *Truncate* (`sql-truncate.html`): `TRUNCATE` fires no `ON DELETE` triggers but does fire `ON TRUNCATE` triggers, with *"all `BEFORE TRUNCATE` triggers … fired before any truncation happens"*; the `CASCADE`/`RESTRICT` definitions and *"This is the default"* for `RESTRICT`; the `TRUNCATE` privilege requirement; the `ACCESS EXCLUSIVE` lock per table; *"TRUNCATE is not MVCC-safe"*; and that truncation is rolled back if the surrounding transaction does not commit.
- *Create Trigger* (`sql-createtrigger.html`): `TRUNCATE` as a trigger event, *"though only `FOR EACH STATEMENT`"*, and the trigger-kind table's empty row-level cell for TRUNCATE; the alphabetical order of same-kind triggers; `TRIGGER` privilege on the table plus `EXECUTE` on the function; the statement that row changes caused by foreign-key enforcement *"are treated as part of the SQL command that caused them"* and fire the referencing table's triggers, with the caution that a `BEFORE` trigger interfering with a referential action *"can lead to constraint violations or stored data that does not honor the referential constraint"*; and that TRUNCATE firing is a PostgreSQL extension of the standard.
- *13.3.1-13.3.4, Table-Level / Row-Level Locks and Deadlocks* (`explicit-locking.html`): the four row-lock modes and Table 13.3; which statements take `ACCESS EXCLUSIVE` (including `TRUNCATE` and `DROP TABLE`), `ROW SHARE` (a locking `SELECT`) and `SHARE ROW EXCLUSIVE` (`CREATE TRIGGER`); *"Row-level locks do not affect data querying; they block only writers and lockers to the same row"*; and the deadlock guidance about consistent ordering and taking the most restrictive lock first.
- *Select, The Locking Clause* (`sql-select.html`): the clause's general form and its four strengths; *"The use of `FOR NO KEY UPDATE`, `FOR UPDATE`, `FOR SHARE` or `FOR KEY SHARE` requires `UPDATE` privilege as well (for at least one column of each table so selected)"*; that the locked rows are the returned rows; and `NOWAIT` / `SKIP LOCKED`.
- *13.2.1 / 13.2.2, Read Committed and Repeatable Read* (`transaction-iso.html`): Read Committed as the default level; the rule that a second updater *"will ignore the row if the first updater deleted it"* and re-evaluates the search condition; and the `could not serialize access due to concurrent update` rollback under Repeatable Read.
- *13.4 / 13.4.2, Data Consistency Checks at the Application Level* (`applevel-consistency.html`): the documented difficulty of check-then-act under Read Committed; that pinning a row's current validity *"one must use `SELECT FOR UPDATE`, `SELECT FOR SHARE`, or an appropriate `LOCK TABLE` statement"*; and that a locking read blocks other transactions only until it commits or rolls back.
- *Alter Table, DISABLE/ENABLE [ REPLICA | ALWAYS ] TRIGGER* (`sql-altertable.html`): what a disabled trigger is, that toggling internally generated constraint triggers requires superuser privileges, that trigger firing is governed by `session_replication_role`, and that `ALTER TABLE` requires table ownership.
- *19.11.1, Statement Behavior* (`runtime-config-client.html`): `session_replication_role` — values `origin`/`replica`/`local`, *"Only superusers and users with the appropriate `SET` privilege can change this setting"*, and *"Since foreign keys are implemented as triggers, setting this parameter to `replica` also disables all foreign key checks"*; `default_transaction_isolation` — *"The default is 'read committed'"*; and `lock_timeout`.
- *41.10.1, Triggers on Data Changes* (`plpgsql-trigger.html`, re-read): `TG_OP` is `TRUNCATE` for a TRUNCATE trigger, `NEW` and `OLD` are *"null in statement-level triggers"*, and although the return value of a statement-level `BEFORE` trigger is always ignored, such a trigger *"might still abort the entire operation by raising an error"*.
- *41.5.2, Executing SQL Commands* (`plpgsql-statements.html`): the `PERFORM query` statement — *"Write the `query` the same way you would write an SQL `SELECT` command, but replace the initial keyword `SELECT` with `PERFORM`"* — the note that a row-returning command *"will be rejected as an error"* without `INTO`, and that `FOUND` is set true only if the query produced at least one row. This is why §6.8's guard is written as `PERFORM … FOR KEY SHARE` followed by `IF NOT FOUND`.

**Repository reads added in rev 1.3**

- `src/features/checkout/service.ts:126-135` — the repository's existing lock-then-check idiom inside a Prisma interactive transaction: the comment *"Lock the cart row so two concurrent submissions cannot both consume the same lines"*, a `$queryRaw` `SELECT "id" FROM "carts" WHERE … FOR UPDATE`, and an immediate `locked.length === 0` throw. Rev 1.3's trigger guard is the same pattern, one level down.
- `src/features/admin/actions.ts:253-303` — read for **statement order**, not for the first time: `deleteAdminUserAction` opens one `$transaction`, does an **unlocked** `transaction.user.findUnique` (:254-257), runs the vendor cascade `deleteMany`s (:263-277) and the order chain (:281-292), writes the `USER_DELETED` audit row (:295-301), and only then issues `transaction.user.delete` at :302 — so the `users` row lock is the **last** thing the deletion takes. That ordering is what §6.8.2's deadlock and interleaving analysis is written against.
- `prisma/schema.prisma:228-271` — the `User` model: `id String @id @default(uuid()) @db.Uuid` (:229) and exactly one field-level `@unique`, on `email` (:230). Read again in **rev 1.4**, because rev 1.3 drew the wrong conclusion from it: the "key values" rule in §13.3.2 is defined by the **index**, not by whether a foreign key actually uses it, so both `id` and `email` make a write to that column a `FOR UPDATE`-class update. See §6.8.4.
- Greps run in rev 1.3 over the whole repository: **no SQL `TRUNCATE` statement anywhere** (only Tailwind's `truncate` utility class and string-helper `truncate()` functions such as `src/features/payments/service.ts:65` and `src/server/delivery/pricing.ts:57`), and **no explicit transaction isolation level** — no `isolationLevel` in `src/`, `prisma/`, `scripts/` or `tests/`, and no `$queryRaw`/`$executeRaw` in `scripts/`. Rev 1.3 therefore designs against the server default and records the deployment's actual setting as an open verification item (§15.4), not as a known value.

**Reads added in rev 1.4 (documentation-only; no database connection, no command, no scratch experiment)**

- `prisma/schema.prisma:228-271` re-read for **every** unique marker on `User`, not just the count: `id` is the `@id`, `email String @unique` (:230), `phone String?` is **not** unique, and the model's only table-level index is the non-unique `@@index([role, status])` (:270).
- `prisma/migrations/20261101102412_init/migration.sql` — the `users` DDL (:31-38) and its two indexes: `CREATE UNIQUE INDEX "users_email_key" ON "users"("email");` (:38) and `CREATE INDEX "users_role_status_idx" ON "users"("role", "status");` (:41). A grep of every migration for `ON "users"(` returns **only those two**, so no later migration added another unique index to the table, and no migration contains `REFERENCES "users"("email")` — nothing in the schema actually references the email key.
- `src/features/admin/actions.ts:186-225` — the admin account-details edit: one `$transaction`, an unlocked `user.findUnique`, then `transaction.user.update({ … data: { name, email, … } })` (:201-208) and an audit row. This is the **only** post-creation write to `users.email` found in `src/` (`emailVerifiedAt` at `src/features/identity/actions.ts:334-336` is a different, non-unique column; profile, role and `sessionVersion` writes are at `identity/actions.ts:643`, `delivery/actions.ts:832`, `seller-couriers.ts:63`, `admin/actions.ts:75/143/201`, `vendor-management-actions.ts:73`, `sign-out/route.ts:78`).
- *Explicit Locking* §13.3.2 re-read verbatim for the `FOR UPDATE` / `FOR NO KEY UPDATE` / `FOR KEY SHARE` definitions and Table 13.3, and an attempt was made to locate the implementing C function: six PostgreSQL `master`-branch sources (`backend/rewrite/rewriteHandler.c`, `backend/parser/parse_relation.c`, `backend/parser/analyze.c`, `backend/executor/execMain.c`, `backend/optimizer/plan/planner.c`, `backend/access/table/tableam.c`) were downloaded **into the git-ignored scratch directory `.local/tmp/pgsrc/`** (`git check-ignore` → `.gitignore:51:/.local/`) and searched locally. The function was **not** found there, and the scratch copies were deleted at the end of the pass; the tree still shows 68 porcelain paths. Rev 1.4's conclusion therefore rests on the manual's wording, and a live `pg_locks` observation is recorded as open item **V5** in §15.5. No claim in this document depends on the outcome, because a collision is the *safer* direction (§6.8.4).
- `prisma/schema.prisma:792-805` — the `AuditLog` model, re-read in rev 1.4 to check the one thing §6.8.4 declines to assert: `audit_logs.actor_id` **is** a foreign key to `users.id` with `onDelete: SetNull` (:795), so an audit-row insert also locks the acting user's parent row in some mode this document does not settle from the cited pages. It does not change the collision analysis, and it is part of V5.
- **Rev 1.4 added no database access of any kind:** no connection string was read, no `psql`/Prisma CLI/Node script was run, no `.sql` file or migration was created or touched, and the only file created, edited or deleted anywhere in the repository is this document (plus the temporary, ignored PostgreSQL sources noted above).

**Schema and migrations**

- `prisma/schema.prisma` — 1415 lines, 38 models, all 38 `@@map`-ed to snake_case tables; `generator client { provider = "prisma-client" }`; `datasource db { provider = "postgresql" }` with **no `url` line**.
  Verbatim reads: `UserRole`/`UserStatus`/`VendorStatus` (10-30), `AuditAction` (150-226), `User` (228-271), `Vendor` (273-330), `VendorVerificationHandoff` (345-359), `CommissionRule`/`CommissionLedger` (665-703), `AccountToken` (730-743), `SignInOtp` (770-790), `AuditLog` (792-806), delivery enums (810-970), `BuyerAddress` (972-997), `CourierProfile` (999-1044), `DeliveryCompanyDriver` (1178-1198), `Notification` (1391-1407). **Rev 1.2 re-read every relation line carrying `onDelete`** and enumerated the fourteen optional-attribution `users` edges cited in §6.7.
- `prisma/migrations/` — 24 folders + `migration_lock.toml`; naming convention `<timestamp>_<snake_case_topic>`; latest `20261208000002_vendor_verification_handoff_table`.
- `prisma7.config.ts` — the CLI datasource comes from `resolveMigrationDatabaseUrl(process.env)`, migrations path `prisma/migrations`.
- `src/lib/config/database-url.ts:99-126` — local (non-deployed) migration URL = `DATABASE_URL` normalised to session mode; deployed = session pooler, then transaction pooler.
- `README.md:426-446` — how the poolers and `vercel-build` interact, and the explicit warning that applied migrations keep stale "NOT APPLIED" headers.

**Legal content layer**

- `src/content/legal/types.ts`, `fingerprint.ts`, `registry.ts` read in full; `terms-of-service.en.ts:65-73,118,150,191`.
- `src/app/(storefront)/legal/[slug]/page.tsx` — the document page: translated chrome via `getServerI18n()`, English-only body, `instant = false`, `robots: { index: false, follow: false }`.
- `src/app/(storefront)/account/settings/page.tsx:215-241` — the existing `id="legal"` section that links every document.
- `src/components/legal/legal-document.tsx` — read in full in rev 1.1 for §8.5: the identifying block it renders (title, `Version`, `Status`, `Effective from`, `Applies to`, `Text fingerprint`), the **hard-coded** `t("legal.statusDraft")` at :60-62, the unconditional draft notices at :85-93, and `fingerprintLabel()` at `registry.ts:223-225` truncating the digest to 12 characters for display.
- `src/i18n/messages/en.json` — the strings §8.5 quotes: `legal.fingerprintNote` (which tells the reader, today, that "No acceptance record exists today, and the mechanism that would store one has not been approved"), `legal.statusDraft`, `legal.version`, and the two `*.consent` label texts used in §3.4.

**Auth, registration, consent and audit paths**

- `src/server/auth/session.ts:70` (`getSessionActor`), `src/server/auth/actor.ts:14-21` (`Actor`), `src/server/auth/guards.ts` (guard list), `src/server/auth/policies.ts`, `src/server/auth/config.ts` (JWT callbacks), `src/server/auth/sign-up-intent.ts`, `src/server/auth/sign-in-otp.ts`, `src/server/auth/oauth-accounts.ts`.
- `src/features/identity/actions.ts:104-185` — `signUpAction`; branch at :139, seller delegation at :144, buyer `user.create` at :153, unique-error catch at :164, verification email at :175.
- `src/server/vendors/registration.ts:53-72` — `createSellerAccount`: `$transaction` at :61, `user.create` :62, `vendor.create` :72.
- `src/features/vendors/onboarding-actions.ts:315-440` — `submitSellerVerificationAction`: consent check :349, `$transaction` :404, guarded `updateMany` :412-428, `recordAuditEvent` :430.
- `src/features/delivery/courier-onboarding-actions.ts:648-725` — `courierReviewStepAction`: consent :655, already-submitted redirect :688, `submitCourierApplication` :693, `user.update { role: "COURIER" }` :703-706.
- `src/features/admin/actions.ts` — re-read verbatim in rev 1.1 for §6.1: `deleteAdminUserAction` at :235, protected-user throw :259, the cascade-delete comment at :260 and the deletes at :262-296, `USER_DELETED` at :295-301, `transaction.user.delete` at :302, the `protected-user` catch :306-308, the **dead** `account-has-records` catch :310-314, `logger.error` :316, generic return :321.
- `src/server/auth/config.ts` — rev 1.1 re-check for §6.4: non-`ACTIVE` accounts end a session at :211, `sessionVersion` at :215 (and `UserStatus` carries only `ACTIVE`/`SUSPENDED`, schema:19-22).
- `scripts/` — contains only `promote-admin.mjs` and `seed.mjs`; there is no erasure or purge tooling of any kind (§6.5).
- `src/server/audit/audit-log.ts` — `recordAuditEvent(client, input)` in full.
- `src/components/vendor/verification-summary.tsx:129-141`, `src/components/delivery/courier-review-step-form.tsx:105-121` — the two `name="consent"` checkboxes.
- `src/components/vendor/seller-account-step-form.tsx:15,43,74` — the seller account step reuses `signUpAction` with a hidden `accountType="SELLER"`.
- `src/server/security/rate-limit.ts:10-16` — `getClientAddress()` (reads `x-forwarded-for`/`x-real-ip`, truncates to 45 chars, `"unknown"` fallback).
- `src/i18n/config.ts` — `LOCALES = ["en","sw","ar","zh","fr"]`, `DEFAULT_LOCALE = "en"`, `LOCALE_COOKIE = "supplyhub_locale"`, `matchAcceptLanguage`.
- `src/server/db/client.ts` — the runtime `PrismaClient` uses the `PrismaPg` driver adapter with `getServerEnv().DATABASE_URL`.

**Docs**

- `docs/05-data-model-and-postgresql.md` — integrity rules quoted in §7; **no mention of legal acceptance anywhere**.
- `docs/06-authentication-and-authorization.md` — grepped for `legal|terms|accept|consent`: **zero matches**. There is no documented acceptance policy to conform to; this proposal does not contradict any written architecture rule.
- `docs/delivery/DATABASE_SCHEMA_PROPOSAL.md` — the sibling proposal whose section order, pre-flight inspection commands and read-only confirmation table this document deliberately mirrors.
- `docs/delivery/IMPLEMENTATION_PREPARATION.md` — referenced by the M2 migration header as the source of the "verified backup / PITR restore point first" rule used in §13.

**Tests**

- Legal: `tests/unit/legal-registry.test.ts`, `legal-buyer-terms.test.ts`, `legal-confirmed-rules.test.ts`, `legal-content-guardrails.test.ts`, `legal-new-documents.test.ts`, `tests/e2e/responsive/legal-responsive.spec.ts`.
- Registration/roles: `tests/unit/seller-registration-service.test.ts`, `courier-registration-service.test.ts`, `courier-onboarding-actions.test.ts`, `seller-verification-flow.test.ts`, `sign-up-intent.test.ts`, `guards.test.ts`, `policies.test.ts`, `i18n.test.ts`.
- Database-backed: `tests/integration/checkout.test.ts`, `payments.test.ts` — both `describe.runIf(Boolean(process.env.TEST_DATABASE_URL))` with a direct `PrismaClient` + `PrismaPg` adapter, `dotenv/config`, and their own row cleanup.

**Read-only queries against the live database — run in rev 1 only, reproduced here without re-execution** (session pooler, `SELECT` only — the disclosure is §15):

| Query | Result |
|---|---|
| `npx prisma migrate status` | 24 migrations found, **"Database schema is up to date!"** |
| `information_schema.tables` where name like `%legal%` | **0 rows** — no acceptance storage exists |
| `_prisma_migrations` | **28 rows**, 3 with `rolled_back_at` set, 1 applied row with no local folder (§13.2) |
| `pg_trigger` on user tables | 3 live guardrail triggers from the M2 migration, plus storage-engine triggers |
| `pg_type`/`pg_enum` for `UserRole`, `UserStatus`, `AuditAction` | matches `schema.prisma` exactly; 0 `legal`/`terms` labels in `AuditAction` |
| `count(*)` on `users` | 3 rows |

---

## 2. Existing models and relationships (the parts this design touches)

```
users (1) ──< vendors (1:1, owner_id UNIQUE, ON DELETE RESTRICT)
   │      ──< courier_profiles (1:1, user_id UNIQUE, ON DELETE RESTRICT)
   │      ──< delivery_companies (1:1 owner, RESTRICT)
   │      ──< account_tokens (CASCADE) / sign_in_otps (CASCADE) / notifications (CASCADE)
   │      ──< buyer_addresses (CASCADE)
   │      ──o audit_logs (actor_id nullable, SET NULL)
   │      ──o invited_company_drivers (SET NULL)
   │      ┄┄┄ legal_acceptances (proposed, rev 1.2: NO edge — subject_reference copies users.id
   │          without a foreign key; nothing references this table either. §6.3, §6.7)
   └─────o reviewed_* (SET NULL)

courier_profiles.vendor_id  nullable ── NULL = independent courier, SET = seller-managed (RESTRICT)
delivery_company_drivers    (company_id, courier_id) UNIQUE, accepted_at nullable  ← an individual's
                                                                                       acceptance of a link
```

Models that matter as **precedents**, not as edit targets:

| Model | What it proves | Where |
|---|---|---|
| `CommissionRule` + `CommissionLedger` | the house answer to "prove which rule applied at the time": `version @unique`, plus a ledger row that snapshots `basisPoints`, and `onDelete: Restrict` on every financial FK | schema:665-703 |
| `Notification.dedupe_key` | unique idempotency key as `VARCHAR(160)`, comment: "so retried workflows never create duplicate notifications" | schema:1399-1400 |
| `VendorVerificationHandoff.token_hash` | a SHA-256 hex digest is stored as `@db.VarChar(64)`, not `CHAR(64)` | schema:350 |
| `SignInOtp.intent_role` | a role-shaped value deliberately stored as `String?`, and **never** promoted to `User.role` | schema:776 |
| `DeliveryCompanyDriver.accepted_at` | an individual's acceptance timestamp, separate from the row that created the relationship | schema:1189 |
| `AuditLog` | append-shaped evidence: no `updatedAt`, `created_at @default(now())`, a nullable actor link that survives the actor (`SET NULL`), and `target_type`/`target_id` stored as **plain strings** with no FK at all — the exact pattern §6.3 relies on for an identifier that outlives the row it named | schema:792-806 |
| `courier_applications_no_self_review` | a `BEFORE INSERT OR UPDATE` trigger that raises a named exception is **already in production** | migration 20261202000001:100 |

---

## 3. Current-architecture findings

### 3.1 There is no acceptance storage, anywhere

No model, table, enum label or column records agreement. Verified three ways: `schema.prisma` has no matching model (38/38 models reviewed); the live database has no `%legal%` table; and `AuditAction` has 0 `legal|terms` members. The earlier draft file `.local/tmp/legal-acceptance-schema-proposal.sql` was never applied and is **defective** — its foreign key references `"User"("id")`, but every table here is `@@map`-ed to snake_case, so the real target is `"users"("id")`; it also carries only 2 of the 8 document codes and no language field.

### 3.2 The document registry is authoritative and server-only

`legalDocuments` is built at module load: `version: "1.0"`, `status: "DRAFT_UNPUBLISHED"`, `preparedOn: "2026-12-10"`, `effectiveFrom: null`, and `fingerprint: documentFingerprint(document.body)` (`registry.ts:196-207`). The eight codes are `TERMS_OF_SERVICE`, `BUYER_TERMS`, `SELLER_AGREEMENT`, `DELIVERY_PARTNER_AGREEMENT`, `PRIVACY_POLICY`, `REFUND_CANCELLATION_POLICY`, `ACCEPTABLE_USE_SECURITY_POLICY`, `DISPUTE_RESOLUTION_POLICY`; two are listed as not started (`ACCEPTANCE_AND_VERSIONING_RECORDS`, `COOKIE_POLICY`).

`registry.ts` starts with `import "server-only"`, and `fingerprint.ts` imports `node:crypto`. **A browser cannot read the registry or recompute a hash** — which is the property the acceptance design depends on.

Nothing currently consumes `version`, `status` or `fingerprint` for a decision. `fingerprint` is rendered as display text only, and no code path tests `status === "PUBLISHED"`. Adding a reader is Step 2's job and breaks nothing.

### 3.3 Actor roles in the legal pack are not account roles

`LegalActorRole` = `BUYER | SELLER | SELLER_MANAGED_AGENT | INDEPENDENT_AGENT`; `UserRole` = `CUSTOMER | VENDOR | ADMIN | COURIER | DELIVERY_COMPANY`. They are not interchangeable:

- `SELLER_MANAGED_AGENT` vs `INDEPENDENT_AGENT` is **not** an account role at all — it is `CourierProfile.vendorId` being set or null (schema:1003-1007), a value that can change after acceptance.
- `ADMIN` and `DELIVERY_COMPANY` have no legal capacity in the drafted pack (no document lists them in `appliesTo`).
- The signup-intent role (`BUYER|SELLER|COURIER`) is a routing hint stored as a string on `SignInOtp` and, verified in `config.ts`/`oauth-accounts.ts`/`sign-in-otp.ts`, **never reaches `User.role`**. It must not be treated as an accepted role either.

A mapping layer is therefore required (§8.2). It must be a pure server-side function so the same rules are testable and unusable from a form.

### 3.4 The existing "consent" checkboxes do not mean agreement

Their actual English label text, read from `src/i18n/messages/en.json`:

| Control | Label | Server handling |
|---|---|---|
| Seller verification summary (`verification-summary.tsx:132`) | "I confirm these documents are mine and are accurate, and I agree to a manual review by a SupplyHub administrator." | required at `onboarding-actions.ts:349`; **never persisted** |
| Courier review step (`courier-review-step-form.tsx:113`) | "I confirm these details are mine and accurate." | required at `courier-onboarding-actions.ts:655`, zod `z.literal("true")` in the review schema; **never persisted** |

Both are identity-accuracy declarations. Overloading either one to mean "I agree to the Terms of Service" would (a) misrepresent what the person ticked, which is precisely what §4 of the brief forbids ("do not claim that an acceptance is valid if the corresponding document was not actually presented"), and (b) silently change the meaning of `courier-onboarding-actions.test.ts:269-291`, the only consent assertions in the suite. **Recommendation: leave `consent` exactly as it is; add separate, per-document controls with their own field names**, each naming the document title and version it agrees to and linking to its page (§8.5 rules 1-2).

### 3.5 Buyer and social registration have no terms control at all

Grep across `src/components/auth` and `src/features/identity` for `consent|terms|legal|checkbox` returns nothing except the `accountType` radio. `signUpAction` creates a row at `identity/actions.ts:153` with no agreement step. The same is true of the social path: a brand-new Google user is created in `src/server/auth/oauth-accounts.ts:134` with an explicit `role: "CUSTOMER"`, mid-callback, with no form submission of its own. **Any buyer acceptance must be attached to the password sign-up form; social accounts need a first-login acceptance path, or they will never have a record** (§14 R2, R14).

### 3.6 Carried-over assumption corrected

A previous phase's notes recorded `UserStatus` as having a deactivated state and `locationConsentAt` as a consent-timestamp precedent. Both were wrong:

- `enum UserStatus { ACTIVE SUSPENDED }` — two labels only (schema:19-22), verified against `pg_enum`.
- `CourierProfile.location_consent_at` has **no writer anywhere in `src`** — only a select in `src/server/delivery/queries.ts:88` and a read gate in `src/features/delivery/shipment-location.ts:84`. It is a deferred column, not a precedent for an acceptance write, so it is excluded from the design.

### 3.7 Nothing persists an IP address or a user agent

`getClientAddress()` exists only to build rate-limit keys and truncates to 45 characters; no column in any of the 38 models stores an address or an agent string. The repository also states a position against user-agent reliance — `src/features/vendors/verification.ts:550-559`: a UA "is both spoofable and wrong half the time", and "Authorization for every write still happens in the route handlers, from the session actor alone". Storing device fingerprints as legal evidence would be a new, undocumented PII surface in a product whose Privacy Policy is still an unpublished draft. §14 R4 turns this into an explicit decision rather than a silent default.

### 3.8 Server-action conventions a new service must follow

Every mutation is a Server Action (`"use server"`, `(previousState: FormState, formData: FormData) => Promise<FormState>` via `useActionState`) behind a factory-built zod schema and `firstFieldErrors`; the 15 API route handlers are for files, exports, health and a webhook only. Duplicate handling is either a pre-existence read, a guarded conditional `updateMany` + `count !== 1` throw, or `isUniqueConstraintError` on P2002 (defined 3× privately plus once exported). Every audit write happens **inside** `database.$transaction`. Rate limits live in `AUTH_RATE_LIMITS`. The proposal adopts all five conventions instead of inventing new ones.

---

## 4. Proposed data model

### 4.1 Requirements the model must satisfy

| Requirement (brief §3/§4) | Design answer |
|---|---|
| Unique acceptance id | `id UUID` primary key, app-generated like every other model |
| Which person, permanently | `subject_reference UUID NOT NULL` — the `users.id` value copied server-side at acceptance time. **Not a foreign key**, so it cannot be restricted, cascaded or nulled by anything that happens to the account (§6.3, §6.7). In rev 1.2 it is the **only** identity column in the table |
| Which account row represents them today | **not stored** (rev 1.2). Every read is `subject_reference = <actor id>`, which is the same value while the account exists. The nullable `user_id` FK rev 1.1 proposed was removed because Postgres nulls it through an ordinary `UPDATE` that no trigger can distinguish from a tampering one (§6.7) |
| Which capacity | `role_at_acceptance "LegalActorRole"` — frozen at write time |
| Which document | `document_code "LegalDocumentCode"` |
| Which version | `document_version VARCHAR(32)` — snapshot, not a FK (§5) |
| Which exact words | `document_fingerprint VARCHAR(64)` — server-computed SHA-256 (§8.5) |
| Which language was presented | `locale VARCHAR(8)` — server-resolved; honest limits in §4.4 |
| When | `accepted_at` (the act) and `created_at` (the record), both server-generated — §4.3, §8.5 |
| How / from where | `source "LegalAcceptanceSource"` — set by the code path, never by the client |
| History must survive edits | append-only: no `updatedAt`, no `deletedAt`; an **unconditional** `UPDATE` block plus an unconditional `DELETE` block, with no column exception (§7) |
| No duplicates | composite unique on (subject, role, code, version) — keyed on `subject_reference`, so it still holds after the account row is gone |
| Deleting an account must not destroy evidence | the table is not touched by the deletion at all: no FK, no cascade, no referential `SET NULL`, no column that changes value (§6.3, §6.7) |
| No broken foreign keys | the model declares **no** foreign key, so the admin transaction can never raise P2003 because of this table, and no future edge can quietly reintroduce the problem (§6.7) |
| Marketing consent stays separate | nothing here is a marketing flag; no marketing mechanism exists today (§3.7) |

### 4.2 Proposed enums

```prisma
/// The legal capacity a person held at the instant of acceptance. Deliberately NOT UserRole:
/// the document pack is keyed on capacity, and the agent split lives in CourierProfile.vendor_id,
/// which a later hire or departure can change.
enum LegalActorRole {
  BUYER
  SELLER
  SELLER_MANAGED_AGENT
  INDEPENDENT_AGENT
}

/// One label per document that can be accepted. Values must match the `code` fields in
/// src/content/legal/registry.ts exactly; a unit test enforces the two lists against each other.
/// ACCEPTANCE_AND_VERSIONING_RECORDS and COOKIE_POLICY are absent because neither is drafted:
/// a code that has no body has no fingerprint, and a fingerprint is the point of the row.
enum LegalDocumentCode {
  TERMS_OF_SERVICE
  BUYER_TERMS
  SELLER_AGREEMENT
  DELIVERY_PARTNER_AGREEMENT
  PRIVACY_POLICY
  REFUND_CANCELLATION_POLICY
  ACCEPTABLE_USE_SECURITY_POLICY
  DISPUTE_RESOLUTION_POLICY
}

/// Which flow produced the acceptance. Server-assigned by the calling action; the client cannot
/// set it, so it cannot be used to launder a records-only "acceptance" with no presentation.
enum LegalAcceptanceSource {
  BUYER_SIGN_UP
  SELLER_SIGN_UP
  SELLER_VERIFICATION
  COURIER_APPLICATION
  ACCOUNT_SETTINGS
}
```

**Why an enum rather than `String` (which `SignInOtp.intent_role` uses):** this column is the thing a regulator or a court will read. A typo in `document_code` would create an acceptance record that belongs to no document, and the composite unique would happily allow it. The cost is one `ALTER TYPE` per new document, and the accepted cost is documented in §13.4.

**Why a third enum for `source`:** "acceptance method" is one of the required fields, and a free-text column invites values like `"signup"` and `"sign_up"` in the same evidence set. A closed set of five, each corresponding to a real call site, makes a query like "which flow produced the fewest acceptances" answerable.

### 4.3 Proposed model

```prisma
/// One row per (person, capacity, document, version). Immutable legal evidence: a row exists if and
/// only if that authenticated person was shown that exact text and agreed to it. Never updated,
/// never deleted, never back-filled for someone who was not shown the document.
model LegalAcceptance {
  id                  String             @id @default(uuid()) @db.Uuid
  /// Which human this record is about, permanently. Copied server-side from the same actor id the
  /// write is authenticated with; deliberately NOT a foreign key, so no account deletion — future or
  /// existing — can restrict, cascade or otherwise touch this row (§6.3). In rev 1.2 this is the only
  /// identity column: the nullable `user_id` link rev 1.1 added is removed, because Postgres nulls a
  /// SET NULL foreign key with an ordinary UPDATE that no trigger can tell apart from a reassignment
  /// (§6.7). Once the account is gone it is a pseudonymous subject key, not a name, an email or a
  /// contact address (§6.5).
  subjectReference    String             @map("subject_reference") @db.Uuid
  /// Frozen here, not read back from users.role later: a buyer who becomes a seller does not
  /// retroactively accept the Seller Agreement, and a courier who leaves a seller does not lose
  /// the agent agreement they signed as that seller's agent.
  roleAtAcceptance    LegalActorRole     @map("role_at_acceptance")
  documentCode        LegalDocumentCode  @map("document_code")
  /// Snapshot of registry.version at write time. No foreign key: the registry lives in Git (§5).
  documentVersion     String             @map("document_version") @db.VarChar(32)
  /// SHA-256 hex of canonicalText(body) as produced by src/content/legal/fingerprint.ts on the
  /// server. Proves which words were accepted, not only which clause.
  documentFingerprint String             @map("document_fingerprint") @db.VarChar(64)
  /// The interface locale the control was rendered in. See §4.4: the document body itself is
  /// English-only today, so this describes presentation, and the fingerprint describes the text.
  locale              String             @db.VarChar(8)
  source              LegalAcceptanceSource
  acceptedAt          DateTime           @map("accepted_at") @db.Timestamptz(6)
  createdAt           DateTime           @default(now()) @map("created_at") @db.Timestamptz(6)

  @@unique([subjectReference, roleAtAcceptance, documentCode, documentVersion],
           map: "legal_acceptances_subject_role_document_version_key")
  @@index([documentCode, documentVersion, acceptedAt])
  @@map("legal_acceptances")
}
```

**One identity column, deliberately.** Rev 1 collapsed "whose agreement is this" and "which account row represents them" into a single `Restrict` foreign key, which put the design in conflict with the admin delete path. Rev 1.1 split them into `subject_reference` plus a nullable `user_id` link. Rev 1.2 collapses them again — onto the **permanent** side — because the second half turned out not to be protectable: a foreign key column that Postgres is allowed to rewrite is a column an attacker can also rewrite, and the database cannot tell the two apart (§6.7). `subject_reference` answers the only question the evidence needs answered, and it answers it identically while the account exists and after it does not.

Uniqueness is keyed on `subject_reference` rather than an account link for the reason rev 1.1 gave and rev 1.2 strengthens: Postgres treats `NULL`s in a unique index as distinct, so a constraint over a nullable column stops constraining exactly when the record matters most — a person who re-registers after deletion. A `NOT NULL` subject key keeps holding over a value that always exists, and no code path can null it.

The single index the model adds beyond the unique key is `(document_code, document_version, accepted_at)`, for the "who accepted this version, when" reporting read. The per-subject read (`findLegalAcceptances`, §9) is already served by the unique index, whose leading column is `subject_reference` — so **the `(user_id, accepted_at)` index rev 1.1 proposed disappears with the column**, and no replacement is needed.

**No relation line is added to `User`.** Rev 1.1 proposed `legalAcceptances LegalAcceptance[] @relation("UserLegalAcceptances")`; rev 1.2 removes it, and it is the only `User`-model edit the design ever needed. That is the point of the change: the evidence table has no edge in either direction, so nothing in the schema can issue a referential `UPDATE` or `DELETE` against it (§6.7, invariant 1). The read path does not lose anything — it never needed a join, only the actor's own id.

**Why both `accepted_at` and `created_at`:** `accepted_at` is the moment of the legal act, taken from the server clock inside the request. `created_at` is the moment the evidence entered the system. Normally identical; the distinction matters the day a record has to be reconstructed from another source (a signed PDF, an operator transcript) and an auditor needs to see the difference between "agreed on" and "recorded on". Both are server-written. This is also why `acceptedAt` has no `@default`: a row whose acceptance time was never asserted should fail, not silently inherit the insert time.

**Why no `deleted_at`, no `updated_at`, no `status`:** every one of those columns advertises "this row can change". `docs/05-data-model-and-postgresql.md:62-64` allows soft deletion "only where it has a clear business or compliance purpose" and instructs "Never cascade-delete financial records or order history without an explicitly reviewed retention policy". Legal evidence is the stricter case, not the looser one.

**Why no `role_at_acceptance "UserRole"`:** it would answer a different question than the pack asks. `COURIER` cannot tell you which of the two agent documents applied, and `CUSTOMER`/`VENDOR` would need a translation table anyway. If the owner also wants the raw account role for forensic cross-checks, that is one nullable column added later — deliberately not guessed at here.

### 4.4 What `locale` can honestly claim

The five UI locales are `en, sw, ar, zh, fr`, and the legal body modules are `*.en.ts` only. A Swahili-reading buyer therefore sees a Swahili page frame around an English document. Recording `locale = "sw"` alongside the English fingerprint is accurate and useful (it proves what language they were *spoken to in*, and that no Swahili text was ever promised to them) — but it must never be presented as "the Swahili terms". When translated bodies exist, the fingerprint becomes per-locale and the versioning question in §14 R7 becomes live. The column is sized `VARCHAR(8)` to hold a BCP-47 tag without redesign.

---

## 5. Should document metadata live in the database?

**Recommendation: no `LegalDocument` / `LegalDocumentVersion` table in Step 2.** Evaluated:

| | Add a metadata table | Registry + snapshot columns (recommended) |
|---|---|---|
| Proves which words were accepted | yes | yes — the fingerprint is carried in the acceptance row itself |
| Survives a code rollback | yes | yes — no dependency on the registry still containing that version |
| Queryable without deploying | yes | yes |
| Single source of truth | **no — two sources that can drift** | yes |
| Keeps counsel review as a Git diff | degraded (a DB row is untraceable) | yes — this is the stated reason the text lives in modules (`types.ts:4-7`) |
| Needs a deploy hook to sync | yes | no |
| Extra models / duplication (brief §3 forbids unnecessary ones) | yes | no |

The decisive point is that the acceptance row is **self-contained evidence**: code + version + fingerprint + locale + time + capacity + person. Nothing is needed from the registry to interpret it, so a registry that has since moved to `1.1` cannot invalidate the record. A mirror table would add a second authority that can disagree with Git, and the app has no release process to keep them in step.

**What to add instead (code, not schema):** a frozen `FINGERPRINT_HISTORY` map in a new `src/content/legal/fingerprint-history.ts` — `{ "1.0": { TERMS_OF_SERVICE: "7f742e082d36…", … } }` — asserted equal to the live registry by a unit test alongside the existing `legal-registry.test.ts`. That converts "someone edited a clause and kept calling it 1.0" from a silent legal failure into a red test, which is the concrete risk a metadata table would otherwise be bought to cover. Revisit a table only if acceptance history must be readable by an environment that cannot deploy code, or when translated bodies make `(code, version, locale)` a real composite key.

---

## 6. Account deletion and immutable legal evidence

**Cardinality, first.** `users` 1 ── N `legal_acceptances`: one person, many documents, many versions, many capacities over time. One document/version, once accepted, is one row per person **per capacity** — which is the brief's rule that "one acceptance does not automatically cover another role". A seller who also drives for themselves holds `SELLER` and `INDEPENDENT_AGENT` rows independently. No relationship to `vendors`, `courier_profiles` or `delivery_companies` is proposed: those rows are mutable and deletable, and evidence must not inherit their fate — the capacity is already frozen in `role_at_acceptance`. Snapshotting those ids "for a deeper audit trail" is the same category of choice as option E below, and is rejected for the same reason.

### 6.1 What the existing deletion flow actually does

Re-read verbatim in rev 1.1 (`src/features/admin/actions.ts`):

| Behaviour | Where |
|---|---|
| `deleteAdminUserAction` is a Server Action taking a user id, resolving the target, and refusing self-deletion | :235, guard ~:248 |
| Protected accounts (typically the last admin) throw `protected-user` | :259 |
| `// Cascade-delete dependent records so accounts with history can be removed.` — then **fifteen** delete statements (`:263-292`): product images, inventory movements, cart items, commission ledger rows, payouts, vendor orders, products, vendor departments, the vendor row, order items, vendor orders by order, commission ledger by order, refunds, payments and orders | :260-296 |
| Writes `USER_DELETED` with `targetType: "user"`, `targetId: target.id`, `metadata: { role }` | :295-301 |
| `await transaction.user.delete(...)` — a **physical** `DELETE` of the `users` row, in the same transaction | :302 |
| `catch` maps `protected-user`, then a **dead** `account-has-records` branch (no code throws it), then `logger.error("admin.user_delete_failed")` and a generic `accountDeleteFailed` return | :306-321 |

Three facts follow, and they are the whole constraint set for this section:

- **The row is gone, not hidden.** `users` has no `deleted_at`; the only soft-deletion precedents in the whole schema are `buyer_addresses` (:990), `courier_documents` (:1101) and `vendor_documents` (:1128) — addresses and uploaded documents, never an account. Name, email and profile attributes do not survive.
- **The audit trail does survive the person.** `AuditLog.actorId` is nullable with `onDelete: SetNull`, while `targetType` and `targetId` are plain strings (schema:792-806). The `USER_DELETED` event therefore keeps the deleted UUID in `audit_logs.target_id` after the account is gone — which is why the evidence design does not need to copy identity material into its own table.
- **A foreign-key failure on this path would be invisible.** Any P2003 raised by a restrictive FK lands past the dead `account-has-records` branch, in the generic `accountDeleteFailed` message (:321) with a `logger.error` (:316). An admin would see "something went wrong", not "this account has legal records".

**Two pre-existing findings, recorded for context only — not for action in Phase 2.** First, this path cascade-deletes *financial* rows (commission ledger entries, payouts, refunds, payments), which is what `docs/05-data-model-and-postgresql.md:62-64` forbids without a reviewed retention policy. Second, its FK coverage is already incomplete: it never deletes `courier_profiles` or `delivery_companies` rows, and both reference `users` with `ON DELETE RESTRICT` (schema:1002 `CourierProfile` and schema:1141 `DeliveryCompanyOwner`), so a courier or company owner already hits an unhandled foreign-key failure here. Both matter to this proposal for one reason: they show the deletion path's referential behaviour is already inconsistent and its errors already unreadable, so adopting `Restrict` for legal evidence would be leaning on a mechanism this flow has not demonstrated it can handle.

### 6.2 Why rev 1's `onDelete: Restrict` was the wrong answer

Rev 1 proposed a required `user_id` FK with `onDelete: Restrict` and recommended that the admin flow "accept the failure and make it intentional". Re-checked against §6.1, that has four defects:

1. **It breaks a working admin workflow to make a point that a nullable FK makes better.** Every deletion after the first acceptance becomes an error.
2. **It makes the destructive fix the path of least resistance.** That function is *already* structured as "cascade-delete dependent records" (:260). A blocked deletion invites a follow-up commit that adds `legalAcceptance.deleteMany({ where: { userId } })` beside the other fifteen deletes, where it would look exactly like the house pattern. A proposal whose happy path is "add one more line to the cascade block" is a proposal that will lose its evidence.
3. **The failure mode is unobservable** (§6.1, third bullet), so nobody would even get a clear error to design around.
4. **It silently decides an undecided legal question.** Whether an account may be deleted while its agreements are retained is a retention/erasure policy call. Encoding it as `Restrict` makes the schema argue the case instead of presenting it (§6.5).

`onDelete: Cascade` was rejected outright in rev 1 and stays rejected: it destroys legal evidence as an unrequested side effect of an unrelated admin click, directly contradicting `docs/05-data-model-and-postgresql.md:62-64` ("Never cascade-delete financial records or order history without an explicitly reviewed retention policy" — legal evidence is the stricter case).

### 6.3 The design after rev 1.2: one permanent identity column, and no link to unlink

Rev 1.2 keeps rev 1.1's permanent column and removes its mutable link. The PostgreSQL behaviour that forces the choice, the three alternatives and the resulting invariants are in **§6.7**; this section states what the table now does.

- **`subject_reference UUID NOT NULL`, no foreign key.** The `users.id` value at the instant of acceptance, permanently, in the evidence row. Nothing references this table with an FK and it references nothing, so no deletion anywhere in the schema — present or future — can restrict, cascade, null or otherwise touch a row. When the account is removed the value stops resolving to a row, which is precisely pseudonymisation: the record still identifies *a* subject, not a name, an email address or a contact.
- **~~`user_id UUID NULL` → `users.id` with `ON DELETE SET NULL`~~ — removed in rev 1.2.** It was the one column the immutability trigger had to leave writable, which made it the one column anyone able to `UPDATE` the table *could* write, to `NULL` or to another account's id. PostgreSQL performs its own `SET NULL` as an ordinary `UPDATE` and exposes no trigger-visible cause (§6.7), so the rule "only the foreign key may change this" cannot be expressed. Deleting the column deletes the attack surface.

| Event | `users` row | `legal_acceptances` row |
|---|---|---|
| Admin deletes an account that has acceptances (existing code, **unedited**) | removed | **kept, and untouched**: no FK exists, so no referential action runs against this table and **no column changes value**. Every byte, including `subject_reference`, is identical afterwards |
| A person re-registers later | new row, new UUID | no constraint clash and no silent merge; whether that new subject *is* the old one is not answered by this table (§6.5 item 5) |
| Application code attempts `UPDATE` | — | rejected by the **unconditional** trigger (§7). There is no excluded column any more |
| Application code, a migration, or a mistaken `deleteMany` attempts `DELETE` | — | rejected by the unconditional `DELETE` trigger (§7). No cascade path exists in either direction |
| A future, separately approved erasure | — | only reachable through the explicit procedure reserved in §6.5 item 7; no trigger exception is built here, and none is needed for normal operation |

What the three requirements from the brief each get, concretely:

- **Evidence is not silently deleted when an ordinary account is deleted.** No code on the delete path writes to `legal_acceptances`, and — unlike rev 1.1 — neither does Postgres. The row count *and the row contents* are unchanged after deletion, which §12 turns into an integration assertion on every column.
- **Immutability is total.** Because no referential action can target this table, §7's trigger needs no column exception, so it no longer has a writable hole. The shape/code/trigger layers are otherwise unchanged.
- **No broken foreign keys.** The design introduces **no** edge, so the admin transaction can never see P2003 here, and the `ON UPDATE CASCADE` versus frozen-`subject_reference` contradiction rev 1.1 left in §13.3 disappears with the constraint.

### 6.4 Options evaluated, and why the others were not chosen

These are the **deletion-behaviour** options for the account itself. The three options for how the *evidence row relates to the account* — the question rev 1.2 was asked to settle — are ranked separately in §6.7, and the letters there are unrelated to the letters here.

| Option | Effect on evidence | Effect on the admin flow | Verdict |
|---|---|---|---|
| **A. `SET NULL` + permanent `subject_reference`** (rev 1.1's answer, §6.3) | survives, complete, still uniqueness-constrained — but the link column stays writable, which §6.7 found is not acceptable for evidence | unchanged, still succeeds | **Partly superseded in rev 1.2:** the permanent column is kept as the sole identity; the nullable FK is removed (§6.7) |
| B. `Restrict` + a separately approved erasure path (rev 1's choice) | survives | breaks until the erasure path exists; generic error message; invites a cascade "fix" | Rejected — §6.2 |
| C. Account **soft deletion** (`deleted_at` on `users`, or a `DELETED` status) | survives, and identity material survives too | requires new auth/query surface area everywhere | **Deferred as a business decision, not a schema decision** — see below |
| D. `Cascade` | destroyed | unchanged | Rejected — §6.2 |
| E. Snapshot `user_email` / name columns into the evidence row | survives, more "identifiable" | unchanged | Rejected: it puts fresh personal data into an append-only table that can never be corrected or erased, which is the opposite of §3.7's finding that nothing in this repository stores contact data, and contradicts the brief's "do not introduce additional personal data collection" |

**On C (soft deletion), stated so the owner can decide it on its merits.** It would also prevent evidence loss, and it is a legitimate product direction, but it is not the cheaper one here: `enum UserStatus` has exactly two labels (`ACTIVE`, `SUSPENDED`) verified against `pg_enum`, and the JWT callback ends any session whose account is not `ACTIVE` (`src/server/auth/config.ts:211`, with a `sessionVersion` kill-switch at :215). A `DELETED` label therefore silently invalidates sessions unless every consumer of `status` — including the `@@index([role, status])` access path, admin lists, seller/agent rosters and every guard — is reviewed. And it does not answer an erasure request: the name and email stay in the table, so the account becomes permanently retained data under a different label. Soft deletion is **not** adopted in this proposal, and if the owner later chooses it for other reasons, the rev 1.2 design remains compatible with it without any further change to `legal_acceptances`: with no foreign key, there is no referential action to fire, and `subject_reference` is simply an id that keeps resolving for as long as the account row is kept.

### 6.5 What this design deliberately does not decide

These are business and legal approvals, not implementation details, and Step 2 must not assume an answer:

1. **Retention period.** How long acceptance evidence outlives a deleted account, and whether it ever expires.
2. **Erasure rights.** Whether a deletion request from the person can override retention, who authorises it, and whether it is ever permitted at all. Nothing in the repository implements or documents an erasure path today — `scripts/` contains only `promote-admin.mjs` and `seed.mjs`.
3. **Whether admin deletion should remain available** for an account with acceptance records, or become a privileged action with its own confirmation. This design keeps it available, because deletion no longer touches the evidence at all; that is the conservative technical default, not a ruling.
4. **Whether `subject_reference` itself may be retained** after an approved erasure, or must be destroyed or rotated. The schema supports either outcome; the `@@unique` key depends on it being stable, so rotation has to be decided together with the constraint. **Rev 1.2 makes this the only remaining erasure question about identity**, because the `user_id` link that used to look like a milder alternative no longer exists.
5. **Whether re-registration by the same human must be detected and linked.** This design does not link them, because linking requires storing identity material that §3.7 shows the product does not collect.
6. **Whether the re-identification path is acceptable.** A `subject_reference` can be tied back to a person through `audit_logs` (`target_type = 'user'`, `target_id` = the deleted UUID, written at :295-301) and through any backup or PITR restore. That is a policy question with a legal answer.
7. **The shape of the approved erasure procedure** — the actor identity, second approval, its own audit event, and the trigger exception it needs. Reserved here; not specified, not built.

### 6.6 What Step 2 must do about it

- **No change to `deleteAdminUserAction` is required for correctness**, and none is proposed in this document: with no foreign key pointing at `users`, the existing cascade block simply continues to work and never reaches this table. Step 2 may, with owner approval, (a) make the dead `account-has-records` branch real or delete it, and (b) add admin-facing copy stating that removing an account leaves its recorded agreements in place under an internal id.
- `recordLegalAcceptances` sets `subject_reference` from the server-resolved actor id, in the same statement as the rest of the row. **There is no second identity column to keep in step**, which was rev 1.1's §6.6 requirement and is now structurally impossible to violate.
- Reads key on `subject_reference`, which is also what the per-account read uses while the account exists: `outstandingLegalAcceptances(actor)` filters `subjectReference = actor.userId` (§9). Rev 1.1's warning that a `user_id IS NOT NULL` filter would hide preserved records is obsolete — there is no such column — but the underlying requirement stands and moves to §12: **no read path may assume an acceptance row can be joined to `users`.**
- Erasure, if ever approved, remains the explicit procedure in §6.5 item 7. It now necessarily means dropping and restoring the trigger, which makes it impossible to perform by accident.

### 6.7 Rev 1.2: PostgreSQL referential-action behaviour and the final integrity decision

**The question rev 1.2 was asked to settle.** Rev 1.1 leaves `user_id UUID NULL` deliberately writable: the immutability trigger's `UPDATE OF` list excludes it, because Postgres must be able to null it when an account is deleted. The consequence, exactly as the owner's review states, is that **any role able to `UPDATE legal_acceptances` may null or reassign that column — not only the intended referential action — and the trigger cannot object.** The finding is correct. It is verified below, and resolved by removing the column rather than guarding it.

**Verified PostgreSQL behaviour.** Read from the PostgreSQL 19 (`docs/current`) manual on 2026-12-11. **No database was contacted and no database command was executed in this step** (§15.3), so the deployment's major version is deliberately not asserted here:

| # | Behaviour | Source |
|---|---|---|
| 1 | A referential action is an ordinary statement on the referencing table, and that table's own triggers fire for it: *"If a foreign key constraint specifies referential actions (that is, cascading updates or deletes), those actions are performed via ordinary SQL `UPDATE` or `DELETE` commands on the referencing table. In particular, any triggers that exist on the referencing table will be fired for those changes."* | §37.1 *Overview of Trigger Behavior* |
| 2 | …and a trigger that interferes with such a command is an integrity hazard, not a supported guard: *"If such a trigger modifies or blocks the effect of one of these commands, the end result could be to break referential integrity. It is the trigger programmer's responsibility to avoid that."* | §37.1 |
| 3 | A row trigger is told **what** happened, never **why**. The complete PL/pgSQL trigger-variable set is `NEW`, `OLD`, `TG_NAME`, `TG_WHEN`, `TG_LEVEL`, `TG_OP`, `TG_RELID`, `TG_RELNAME` (deprecated), `TG_TABLE_NAME`, `TG_TABLE_SCHEMA`, `TG_NARGS`, `TG_ARGV`. `TG_OP` is `UPDATE` whether the statement came from an application or from the constraint machinery; `TG_NAME` is the guarding trigger's own name, not the identity of whatever issued the statement. | §41.10.1 *Triggers on Data Changes* |
| 4 | Constraints are still evaluated against the row a referential action produces: *"Note that these do not excuse you from observing any constraints. For example, if an action specifies `SET DEFAULT` but the default value would not satisfy the foreign key constraint, the operation will fail."* This is what makes a `CHECK` able to bind an FK-generated update. | §5.5.5 *Foreign Keys* |
| 5 | A `CHECK` may reference only the row being checked: *"PostgreSQL does not support `CHECK` constraints that reference table data other than the new or updated row being checked… If possible, use `UNIQUE`, `EXCLUDE`, or `FOREIGN KEY` constraints to express cross-row and cross-table restrictions."* And for the one-time case: *"If what you desire is a one-time check against other rows at row insertion, rather than a continuously-maintained consistency guarantee, a custom trigger can be used to implement that"* — with the note that `pg_dump` reinstalls triggers only after data, so a restore is not blocked by it. | §5.5.1 *Check Constraints* |
| 6 | `SET NULL` is the documented tool for *optional* information, not for identity: *"The actions `SET NULL` or `SET DEFAULT` can be appropriate if a foreign-key relationship represents optional information."* `RESTRICT` *"prevents deletion of a referenced row"* and *"does not allow the check to be deferred"*. `SET NULL`/`SET DEFAULT` accept a column list; `ON UPDATE CASCADE` copies a changed referenced value into the referencing rows. | §5.5.5 |
| 7 | Visibility and identity: a row-level `BEFORE` trigger cannot see the change that fired it, and intra-command ordering is *"not in general predictable"*; a row-level `AFTER` trigger sees the completed outer command; a trigger runs *"as the role that queued the trigger event"* unless it is `SECURITY DEFINER`. | §37.2 *Visibility of Data Changes*, §37.1 |

**The limitation, stated explicitly.** **PostgreSQL cannot reliably distinguish an `ON DELETE SET NULL` referential update to `user_id` from an ordinary `UPDATE … SET "user_id" = NULL` issued by application code, using rev 1.1's trigger approach or any documented variant of it.** Facts 1-3 are the entire reason: the engine performs the referential change as an ordinary `UPDATE`, and nothing in the trigger interface reports its cause. This proposal therefore offers **no** trigger that claims to detect the difference, and this is not an oversight to be solved later. A "was the parent account actually deleted?" test inside the trigger is theoretically reachable — facts 5 and 7 describe the visibility such a check would need — but it depends on the undocumented internal ordering of the referential machinery, it requires the checking role to be unable to delete the account in the first place, and it is precisely the interference §37.1 warns can break referential integrity. It is **rejected, not deferred**.

**What rev 1.1's model was exposed to** — any role holding `UPDATE` on the table, which on this deployment is the application role itself (§7's "connects as the table owner"):

| Tamper | Caught by the database under rev 1.1? | Consequence for the evidence |
|---|---|---|
| `SET "user_id" = NULL` while the account is alive | **No** (facts 1-3) | the record now presents as belonging to a removed person; anything keyed on the link stops finding it, and §6.3's "unlinking is pseudonymisation" story becomes forgeable |
| `SET "user_id" = <another account's id>` | **No** (fact 3) | the agreement is reassigned to a different login — the integrity failure the review names |
| Change the subject's `users.id` (`ON UPDATE CASCADE`, which rev 1.1 kept as house style) | Automatically, in the wrong direction | `user_id` follows the new value while the frozen `subject_reference` does not, so the two identity columns silently disagree. This is the contradiction §13.3 carried, and the second reason the edge goes: avoiding it means switching the edge to `RESTRICT`/`NO ACTION`, a larger and less honest change than removing it |

**This repository's own `SET NULL` usage points the same way.** All fourteen `users` edges declared `onDelete: SetNull` are optional attribution pointers — the reviewer on a vendor (`schema.prisma:308`), product (:420), courier application (:1069), courier document (:1099), vendor document (:1126) or delivery company (:1158); the actor of an inventory movement (:460); the audit actor (:795); the requester of a refund (:653); the creator of a payout (:717); the inviter of a company driver (:1186); the assigner (:1327), status actor (:1353) and proof capturer (:1382) of a shipment. In each case the nulled column is a *"who touched this"* value the row can afford to lose, and **none of them sits on a table guarded by an immutability trigger**. Rev 1.1 would have been the first place in this schema where a `SET NULL` column is also the writable hole in an append-only guarantee — and the value it would leave writable is the record's identity, which is the one thing fact 6 says `SET NULL` is not for.

**Alternatives evaluated.** These are the Step 1.2 brief's Options A-C; the letters are unrelated to §6.4's deletion-behaviour options A-E.

| | **Option A** — keep the nullable FK, add enforceable DB-level protections | **Option B** — remove the FK; `subject_reference` is the identity | **Option C** — a separate relationship/link table |
|---|---|---|---|
| Shape | `user_id` FK `ON DELETE SET NULL` **plus** `CHECK ("user_id" IS NULL OR "user_id" = "subject_reference")`, `ON UPDATE RESTRICT`, the existing column-list trigger, and optionally a column-level `GRANT UPDATE (user_id)` to a separate maintenance role | one `subject_reference UUID NOT NULL` column, no relation, an **unconditional** `BEFORE UPDATE OR DELETE` trigger, plus an `AFTER INSERT` existence check (fact 5) | evidence table exactly as in B, plus `legal_acceptance_links (acceptance_id → legal_acceptances, user_id → users)`; only the link is ever deleted or nulled |
| Reassignment to another account | **Blocked** by the `CHECK` — fact 4 is what makes this real, since constraints are evaluated on the FK-generated row image too | **Blocked absolutely**: there is no column to reassign, and the trigger rejects any `UPDATE` from any role | Blocked in the evidence table; the link table would need its own append-only rule, which re-asks this question one table over |
| Unlinking (nulling) a **living** account | **Not blockable**: `NULL` satisfies the `CHECK` (it is the permitted branch), the FK (a null referencing row is simply not required to match) and the trigger's column list | **Blocked**: the unconditional trigger rejects the statement, and no referential action can ever need to write here (fact 2) | Possible silently, unless the link table also gets a trigger — though there the unlink *event* is at least recordable |
| Proof the id ever named a real account | continuous, free from the constraint | at write time only, via the documented insert-time trigger (fact 5), made concurrency-safe by the row lock rev 1.3 adds (§6.8.2); **not** continuous, and deliberately so | continuous while the link exists; nothing afterwards |
| Account-deletion behaviour | succeeds; Postgres nulls `user_id` | succeeds; **the table is not touched at all** | succeeds; the link row goes, evidence untouched |
| Is the evidence immutable? | **No** — one column is writable by construction | **Yes** — every column of every row, from every role, with no exception | Yes for evidence; mutable by design for the link |
| Risks / operational complexity | the unlink half cannot be closed, so the option's headline guarantee is only half true; and its privilege half binds only if the application connects as a role that is neither the table owner nor superuser/`BYPASSRLS` — §7 records that this app connects as the owner, and confirming the live role's privileges needs the database access this step forbids. It also keeps the `ON UPDATE` contradiction and a two-column identity model alive | no continuous existence proof; no Prisma `@relation` / `include` sugar — reads use `subject_reference = <actor id>`, the same value while the account exists; the `AFTER INSERT` trigger takes a `FOR KEY SHARE` lock on a `users` row and must never be widened to `FOR UPDATE` (§6.8.2); and a future FK added *to* this table would collide with the unconditional trigger (R19, guarded by §12's schema-text test) | a second table whose only content is a pointer, plus a dual-write the service must keep in step; *"no link"* becomes permanently ambiguous between *never recorded* and *deliberately unlinked*; §5 already rejects a table for a weaker reason, and the brief forbids unnecessary ones |
| Verdict | **Rejected** — partially enforceable, and the un-enforceable half is the half the review is about | **Adopted** | **Rejected** — buys an existence proof the requirements do not ask for, at a table cost and a sync surface the brief forbids |

**Recommendation: Option B**, with two additions — the unconditional trigger pair of §7 and the insert-time existence check of fact 5.

Rationale, in the order the decision turns:

1. **It is the only option whose guarantee holds against every role that can connect.** Option A's unlink-proof rests on a privilege boundary this deployment probably does not have; Option C's rests on a second table's rules; rev 1.1's rests on nobody noticing the exception. Option B's rests on a trigger that fires for every `UPDATE` and every `DELETE` with no carve-out — and nothing else in the database ever needs to write to this table, because there is no edge. The residual gap is an administrator dropping the trigger, which is identical in all three options and is R15's stated limit.
2. **It deletes the failure rather than guarding it.** The brief asks whether a trigger can tell the FK action from an ordinary update. It cannot (fact 3), and PostgreSQL warns against interfering with a referential action even when you could (fact 2). The right answer to an unanswerable question is to make the question have no referent.
3. **The evidence never depended on the link.** §4.3's uniqueness key, §6.3's pseudonymisation argument, §8.5's "re-identifiable later" rule and §9's evidence read all operate on `subject_reference`. `user_id` existed to serve a join the read path does not need, and to distinguish *"no acceptance"* from *"account removed"* — a distinction no requirement in this project asks the evidence table to make.
4. **What is given up is recoverable at the only moment it matters.** Legal evidence needs the subject id to have been real *when it was written*, not to be pinned to a row that may be deleted later under a retention policy the owner has not yet chosen (§6.5). That is precisely the one-time, insert-only case fact 5 documents a trigger for.

**Exact integrity invariants the eventual implementation must enforce.** Each is machine-checkable, and §12 names the test that proves it:

1. `LegalAcceptance` declares **no** `@relation` and no relation field, **and no model in `prisma/schema.prisma` references it**. Checked in both directions: the second half is what keeps fact 2 from ever applying to this table.
2. `subject_reference UUID NOT NULL` is the only identity column, written from the session actor in the same statement as the rest of the row, and never re-derived from a client value (§8.1).
3. All three mutation-guardrail triggers are **unconditional**: `BEFORE UPDATE` and `BEFORE DELETE`, `FOR EACH ROW`, and `BEFORE TRUNCATE`, `FOR EACH STATEMENT` (the only kind a TRUNCATE trigger can be), **with no `OF` column list and no `WHEN` clause**, each raising `legal_acceptances_immutable`. Rev 1.3 adds the third because the row-level pair cannot stop `TRUNCATE` (§6.8.1).
4. An `AFTER INSERT … FOR EACH ROW` trigger raises unless it can **lock** a live `users` row whose `id` equals `NEW."subject_reference"` — insert-time only, per fact 5, so it never fires during an account deletion and needs no exception. Rev 1.3 requires the read to be `FOR KEY SHARE`, not a plain read: the unlocked form passes while a concurrent deletion is in flight (§6.8.2).
5. Format rules live in SQL, not in the client: `CHECK` on fingerprint `^[0-9a-f]{64}$`, `document_version <> ''`, `locale ~ '^[a-z]{2}(-[A-Z]{2})?$'`, plus the composite unique index `legal_acceptances_subject_role_document_version_key`.
6. `deleteAdminUserAction` contains no statement against `legal_acceptances`, and the account-deletion integration test compares **every column of the surviving row**, not only the row count.
7. No code path issues `update`/`delete` on the model: the service exposes `create` only, the unit test asserts the stub never receives the others, and the model carries no mutable-looking column (`updatedAt`, `deletedAt`, `status`).
8. Actor existence is established **by the trigger's own locking read** (invariant 4) inside the same transaction as the write — never by an application read that ran earlier in the flow, because under Read Committed an earlier snapshot says nothing about the moment of commit (§6.8.2). It is a trigger precondition, never a `CHECK` (fact 5 forbids a cross-table `CHECK`).
9. All four guardrail triggers stay in the default, *simply enabled* state: none is `DISABLED`, none is `ENABLE REPLICA`, none is `ENABLE ALWAYS` (§6.8.3). The guards fire for every ordinary session, while a data-load session that deliberately sets `session_replication_role` is not aborted by a guard written for application writes — the trade-off is recorded, not hidden.
10. The `AFTER INSERT` guard locks with `FOR KEY SHARE` and never with `FOR UPDATE`/`FOR NO KEY UPDATE`/`FOR SHARE`, so a concurrent `users` write that touches neither `id` nor `email` is not queued behind an acceptance insert (§6.8.2); a write to `email` **is** a key-value update and does queue (§6.8.4). And no code path in the acceptance flow takes a lock on a second `users` row afterwards, which is what keeps the deletion path's late `user.delete` from forming a cycle.
11. The guardrail set is proven by tests rather than asserted by prose: §12 must show each of the four statements (`UPDATE`, `DELETE`, `TRUNCATE`, orphan `INSERT`) rejected, and must show both interleavings of an acceptance insert against an in-flight admin deletion.

**Decisions still requiring approval, unchanged by this revision:** the seven items in §6.5 — retention period, erasure rights, whether admin deletion stays available, whether `subject_reference` itself survives an approved erasure, re-registration linkage, the `audit_logs`/backup re-identification path, and the shape of the erasure procedure. Removing the FK decides none of them. It does remove one *apparent* answer: under rev 1.1, "unlink the record" was a mild-looking pseudo-erasure that silently degraded evidence; under rev 1.2 the only way to remove evidence is the explicit §6.5 item 7 procedure, which is what a retention policy can actually be written against.

**Where this decision is reflected:** §0, §1, §2, §4.1, §4.3, §6.3-§6.6, §7, §8.1, §8.5, §9, §11, §12, §13.3, §14 R6/R13 and new R19, §15.3, §16, §17. **§13.0 and §13.2 are untouched: the migration-history discrepancy remains a HARD BLOCKER and remains unresolved.**

**Rev 1.3 amendment.** Option B is confirmed as the design, and nothing in rev 1.3 changes its shape — no column, no relation, no table is added or removed. What rev 1.3 corrects is rev 1.2's *guardrail layer* around it: the unconditional trigger pair did not cover `TRUNCATE`, and the insert-time existence check did not lock. §6.8 works both findings through with sources, and §7 carries the corrected SQL. One consequence is worth stating here rather than only in §7: because rev 1.2 removed the foreign key, **no `TRUNCATE … CASCADE` from any other table can reach this one** — had rev 1.1's `user_id` edge survived, `TRUNCATE "users" CASCADE` would have silently truncated the evidence table with it (§6.8.1, fact T4).

**Rev 1.4 amendment.** Nothing in Option B, in the column set, or in any of the eleven invariants above changes. Rev 1.4 corrects one *lock-mode* statement that rev 1.3 made while defending the design: invariant 10's "an ordinary `users` write is not queued" is true only for writes that avoid the columns with a qualifying unique index, and `users.email` has one (`users_email_key`). The guard therefore collides with the admin email edit as well as with a `DELETE`. That is more serialisation than rev 1.3 claimed, not less, so every conclusion in §6.7 and §6.8 still holds; the correction lands in §6.8.2's fact C3, §6.8.4, §7's comment, §12 case 7, R20 and §15.5.

### 6.8 Rev 1.3: two guardrail defects in rev 1.2, and their correction

Rev 1.2 settled *which* columns may exist. Rev 1.3 checks whether the triggers that protect them actually fire, and they did not — twice over, in ways that only a read of the manual against the SQL exposes. Both are corrected **inside** the existing design: same table, same columns, same two trigger functions (one of them with a changed body), one added trigger. Neither is a business, legal or policy decision, so neither needs an owner approval to be technically right; both do need the owner to see the limits in §6.8.3 before approving. Rev 1.4 changed no mechanism here; it corrected the one place where rev 1.3 mis-stated **which** concurrent `users` writes this lock blocks, and added §6.8.4 to carry the correction.

#### 6.8.1 `TRUNCATE` bypasses the mutation guards

**Verified PostgreSQL behaviour.** Read from the PostgreSQL 19 (`docs/current`) manual on 2026-12-11; **no database was contacted and no command executed** (§15.4), so the deployment's major version is again deliberately not asserted.

| # | Behaviour | Source |
|---|---|---|
| T1 | A bulk wipe is invisible to row-level guards: *"`TRUNCATE` will not fire any `ON DELETE` triggers that might exist for the tables. But it will fire `ON TRUNCATE` triggers. If `ON TRUNCATE` triggers are defined for any of the tables, then all `BEFORE TRUNCATE` triggers are fired before any truncation happens, and all `AFTER TRUNCATE` triggers are fired after the last truncation is performed and any sequences are reset."* | *Truncate* |
| T2 | A TRUNCATE guard **can only be** statement-level: *"...triggers that are specified to fire for `TRUNCATE`, though only `FOR EACH STATEMENT`"*, and the trigger-kind table has no row-level cell for TRUNCATE. Rev 1.2's pair is `FOR EACH ROW`, so it is not merely the wrong event — it is the wrong kind. | *Create Trigger* |
| T3 | `TRUNCATE` *"acquires an `ACCESS EXCLUSIVE` lock on each table it operates on, which blocks all other concurrent operations on the table"*, so there is no interleaving to design around: either the `BEFORE TRUNCATE` trigger aborts the command before any row goes, or the command never starts. Truncation is also *"transaction-safe with respect to the data in the tables: the truncation will be safely rolled back if the surrounding transaction does not commit"*. | *Truncate* |
| T4 | Reachability: *"You must have the `TRUNCATE` privilege on a table to truncate it"*, `RESTRICT` *"Refuse to truncate if any of the tables have foreign-key references from tables that are not listed in the command. This is the default"*, and `CASCADE` *"Automatically truncate all tables that have foreign-key references to any of the named tables, or to any tables added to the group due to `CASCADE`"*. A table with **no incoming foreign key** is therefore reachable only by naming it, and **no cascade chain from another table can ever include it** — a table *with* an incoming key can be wiped by a `CASCADE` aimed at its parent. | *Truncate* |
| T5 | A statement-level trigger is told the event and gets no row image: `TG_OP` is `TRUNCATE`, and `NEW`/`OLD` are *"null in statement-level triggers"*; the return value of a statement-level `BEFORE` trigger is *"always ignored"*, yet *"any of these types of triggers might still abort the entire operation by raising an error"*. So the guard must raise, and may not depend on a row value. | §41.10.1 |
| T6 | `TRUNCATE` is *"not MVCC-safe"*, and firing triggers for it is *"a PostgreSQL extension of the SQL standard"* — portable to this deployment, not to every database. | *Truncate*, *Create Trigger* |

**Was the defect real for this repository?** Yes in principle, and it is cheap to close. No SQL `TRUNCATE` exists anywhere in this codebase (grep of `src/`, `scripts/`, `tests/`, `prisma/` in rev 1.3 — only the Tailwind `truncate` class and unrelated string helpers matched), and nothing in the erasure procedure reserved in §6.5 needs one: an approved erasure is explicitly the "drop the guard, then delete" path, not a bulk statement. So a `BEFORE TRUNCATE` guard breaks no existing flow, and it is the only documented mechanism that closes T1.

**Decision: add a fourth trigger**, `legal_acceptances_no_truncate`, `BEFORE TRUNCATE … FOR EACH STATEMENT`, reusing rev 1.2's `legal_acceptances_reject_mutation()` — which is valid for a statement-level trigger precisely because it never reads `NEW` or `OLD` and returns nothing (T5). SQL in §7. It is **appropriate** for the narrow technical reason in T1/T2/T3, and it is **not** a general anti-wipe guarantee; T4 is the more valuable half of the change and it is a property of rev 1.2's decision, not of this trigger.

#### 6.8.2 The insert-time existence check can race an account deletion

**The defect.** Rev 1.2's guard is:

```sql
IF NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = NEW."subject_reference") THEN
    RAISE EXCEPTION 'legal_acceptances_unknown_subject';
END IF;
```

That `SELECT` is an ordinary, unlocked read. *"Row-level locks do not affect data querying; they block only writers and lockers to the same row"* (§13.3.2), and under the default isolation level each statement takes its own snapshot: *"Read Committed is the default isolation level in PostgreSQL"*, and a query *"sees only data committed before the query began"* (§13.2.1). The repository sets no other level anywhere — no `isolationLevel` in `src/`, `prisma/`, `scripts/` or `tests/` (rev 1.3 grep), and `default_transaction_isolation` is a server setting this step cannot inspect (§15.4). So a check-then-act guard on a row another transaction is deleting is exactly the case the manual calls out: *"It is very difficult to enforce business rules regarding data integrity using Read Committed transactions because the view of the data is shifting with each statement"*, and *"to ensure the current validity of a row and protect it against concurrent updates one must use `SELECT FOR UPDATE`, `SELECT FOR SHARE`, or an appropriate `LOCK TABLE` statement"* (§13.4, §13.4.2).

**Why the interleaving is live in this codebase, not hypothetical.** `deleteAdminUserAction` (`src/features/admin/actions.ts:253-303`) is a long transaction: an **unlocked** `user.findUnique` first (:254-257), the vendor cascade `deleteMany`s (:263-277), the customer-order chain (:281-292), the `USER_DELETED` audit row (:295-301), and only then `transaction.user.delete` (:302). The acceptance write path is a *different* transaction on the same `users` row. With the unlocked check, this schedule is legal:

| # | T_A — acceptance insert | T_B — admin deletion of the same account |
|---|---|---|
| 1 | `INSERT INTO "legal_acceptances" …` (row not yet committed) | `user.findUnique` — plain read, no lock |
| 2 | `AFTER INSERT` guard: `NOT EXISTS` snapshot read **sees** the live row → passes | vendor/order cascade deletes; `USER_DELETED` audit row |
| 3 | service continues in the same transaction (audit row, etc.) | `user.delete` acquires `FOR UPDATE` on the users row — nothing asked for it first, so it succeeds |
| 4 | `COMMIT` | `COMMIT` |

Both commit. The permanent evidence row now names an id that *stopped existing while the guard was running*, and the existence claim was never true at any commit point. It is undetectable afterwards: `target_type`/`target_id` are plain strings on `audit_logs`, so `USER_DELETED` records the same id (§6.1), and nothing in the acceptance row distinguishes this from an acceptance recorded before the deletion. Rev 1.2's §12 integration case 5 runs the insert and the deletion one after the other and cannot see it.

**Verified locking behaviour of the fix.**

| # | Behaviour | Source |
|---|---|---|
| C1 | `FOR KEY SHARE` is the mode whose whole purpose is a referenced parent row: *"Behaves similarly to `FOR SHARE`, except that the lock is weaker: `SELECT FOR UPDATE` is blocked, but not `SELECT FOR NO KEY UPDATE`. A key-shared lock blocks other transactions from performing `DELETE` or any `UPDATE` that changes the key values, but not other `UPDATE`, and neither does it prevent `SELECT FOR NO KEY UPDATE`, `SELECT FOR SHARE`, or `SELECT FOR KEY SHARE`."* In Table 13.3 it conflicts with `FOR UPDATE` only. | §13.3.2 |
| C2 | A `DELETE` takes the conflicting mode: *"The `FOR UPDATE` lock mode is also acquired by any `DELETE` on a row, and also by an `UPDATE` that modifies the values of certain columns. Currently, the set of columns considered for the `UPDATE` case are those that have a unique index on them that can be used in a foreign key (so partial indexes and expressional indexes are not considered)"*. | §13.3.2 |
| C3 | **Rev 1.4 rewrote this row; rev 1.3 had it backwards.** The set in C2 is defined by the *index*, not by whether a foreign key references it — *"those that have a unique index on them **that can be used in** a foreign key (so partial indexes and expressional indexes are not considered)"*, a capability test, followed by *"but this may change in the future"*. On `users`, two columns qualify: `id` (`users_pkey`) and `email` — `schema.prisma:230` declares `email String @unique` and the init migration realises it as `CREATE UNIQUE INDEX "users_email_key" ON "users"("email");` (`20261101102412_init/migration.sql:38`): single column, plain, not partial, not an expression. So the admin email edit (`admin/actions.ts:201-208`) **is** an *"UPDATE that changes the key values"* and takes `FOR UPDATE`, which C1 says the guard blocks. Everything else on the table — `name`, `phone`, `role`, `status`, `email_verified_at`, `password_hash`, `session_version`, and the always-written `updated_at` — has no unique index (the only two indexes on `users` are `users_email_key` and the non-unique `users_role_status_idx`), so those writes are the *"any `UPDATE` that does not acquire a `FOR UPDATE` lock"* case: `FOR NO KEY UPDATE`, which C1 explicitly does not block. | §13.3.2 + `schema.prisma:228-271` + `20261101102412_init/migration.sql:31-41` + the call sites; §6.8.4 |
| C4 | The waiting behaviour is the fail-closed one: `FOR UPDATE` *"will wait for a concurrent transaction that has run any of those commands on the same row, and will then lock and return the updated row (or no row, if the row was deleted)"*; and under Read Committed *"If the first updater commits, the second updater will ignore the row if the first updater deleted it"*, with *"The search condition of the command (the `WHERE` clause) … re-evaluated"* and *"it is the updated version of the row that is locked and returned"*. | §13.3.2, §13.2.1, *Select* |
| C5 | The block is a **wait, not a veto**: *"`SELECT FOR UPDATE` *temporarily blocks* other transactions … but once the transaction holding this lock commits or rolls back, a blocked transaction will proceed with the conflicting operation unless an actual `UPDATE` of the row was performed while the lock was held"* — which is what lets a deletion that simply arrives later still succeed (§10's admin path stays available). | §13.4.2 |
| C6 | Stronger levels do not hang, they abort: *"Within a `REPEATABLE READ` or `SERIALIZABLE` transaction …, an error will be thrown if a row to be locked has changed since the transaction started"*, reported as *"ERROR: could not serialize access due to concurrent update"*. | §13.3.2, §13.2.2 |
| C7 | Privileges: *"The use of `FOR NO KEY UPDATE`, `FOR UPDATE`, `FOR SHARE` or `FOR KEY SHARE` requires `UPDATE` privilege as well (for at least one column of each table so selected)."* The application connects as the table owner on this deployment (§7), so this is satisfied today; a future least-privilege role must keep `UPDATE` on one `users` column for the guard to run. | *Select* |
| C8 | In a PL/pgSQL body a row-returning command *"will be rejected as an error"* unless it has `INTO`, so the guard is written `PERFORM`, and `PERFORM` *"sets `FOUND` true if it produces (and discards) one or more rows, false if it produced no rows"* — which is the test the raise needs. | §41.5.2 |

**Decision: keep the trigger, make it a locking read.** Inside the existing `AFTER INSERT … FOR EACH ROW` guard, replacing the `NOT EXISTS` snapshot read:

```sql
PERFORM 1 FROM "users" u
    WHERE u."id" = NEW."subject_reference"
    FOR KEY SHARE;

IF NOT FOUND THEN
    RAISE EXCEPTION 'legal_acceptances_unknown_subject';
END IF;
```

Answers to the six questions the review asks, in order:

1. **Can the INSERT pass its check while the deletion proceeds?** With rev 1.2's unlocked read: yes, and the schedule above is the proof. With the locking read: no. Whichever transaction reaches the row first holds it, and the other waits (C1, C2, C4).
2. **What locking serialises them?** The `FOR KEY SHARE` row lock held by the trigger from the moment it acquires it **until the end of the acceptance transaction**, against the `FOR UPDATE` row lock that `user.delete` must take (C2) — and, since rev 1.4's correction to C3, against any `UPDATE` of `users.email` as well, which is a key-value update and therefore takes the same mode. Row-level locks *"are released at transaction end"*, so this is a transaction-scoped serialisation point on one row — not a table lock, and not a lock the application has to remember to take.
3. **Does it work with the existing trigger design?** Yes, unchanged in every other respect: same `AFTER INSERT` event, same `FOR EACH ROW`, same `VOLATILE` marking (§37.2 visibility is what makes the registration case work — *"a row-level `AFTER` trigger sees the completed outer command"*), same role as the queuing session, no `SECURITY DEFINER`. A transaction always sees and may lock rows it inserted itself, so the flow where `users` and the acceptance row are written in one transaction (registration, §10 rows 1-4) is unaffected — and §12's integration case 6 keeps exactly that shape, now with the lock in place.
4. **Deadlocks and ordering?** The two paths touch the shared row in opposite orders — the acceptance transaction's **first** lock on the `users` row is inside its only statement, while the deletion's is its **last** statement after ~fifteen other row locks. A cycle therefore requires the acceptance transaction to want a row the deletion already holds; the write path inserts into `legal_acceptances` and `audit_logs` only, and neither table is in the deletion's cascade list (`admin/actions.ts:263-292` never touches either), so **with the code as it stands there is no cycle** — the deleter waits, the inserter commits, the deleter proceeds. This is stated as an observation about the current paths, not a proof about all future ones, so invariants 9-10 and R20 carry the standing guidance: *"The best defense against deadlocks is generally to avoid them by being certain that all applications using a database acquire locks on multiple objects in a consistent order … ensure that the first lock acquired on an object in a transaction is the most restrictive mode that will be needed for that object"* (§13.3.4). Practically: never acquire a `users` row lock before the acceptance insert for a *different* subject, keep the acceptance insert early in its transaction, and bound the wait — `lock_timeout` (*"Abort any statement that waits longer than the specified amount of time while attempting to acquire a lock"*, §19.11.1) is the deployment's lever, and Step 2 must treat a lock/serialization error as a **retryable conflict**, not as a recorded acceptance (§8.4).
5. **If the deletion obtains the lock first?** Under Read Committed the guard's re-evaluated locking read returns *no* row (C4), `FOUND` is false (C8), the trigger raises `legal_acceptances_unknown_subject`, and the whole acceptance transaction rolls back — including the account mutation it was bundled with, which is the all-or-nothing property §8.5 rule 4 and §10 depend on. The deletion completes; no orphan evidence exists; the user-visible outcome is a failed registration step, which is the correct answer for "the account you are accepting terms as no longer exists".
6. **If the acceptance obtains the lock first?** The later `user.delete` at `admin/actions.ts:302` blocks until the acceptance transaction ends, then proceeds normally: the row still exists, the deletion's own cascade list never mentions `legal_acceptances`, and each guard on this table fires only on a command that **names this table** (`UPDATE`/`DELETE` row-level, `TRUNCATE` statement-level) — never on activity in another table — so nothing fires against the evidence row. The acceptance survives, pointing at a now-deleted id — exactly §6.3's "evidence outlives the account" and §12's integration case 5 byte-identical assertion. The *reverse* direction is what rev 1.2 was wrong about: the acceptance arriving during an in-flight deletion now waits or fails instead of slipping through.

**What this buys, and what it does not.** It closes the window in which the existence claim was false at every commit point. It is **not** a continuous constraint: a subject may be deleted one millisecond after the acceptance commits, and that is the retention design (§6.5), not a defect (R19a stands). It adds a `users` row lock held to the end of the acceptance transaction, contention which is trivial at this table's volume (§8.4's "rows ≈ users × documents × capacities ≈ 3 × 8 today") but which becomes real if a bulk back-fill ever inserts acceptances for many subjects — see R20. Rev 1.3 sized that contention by saying no ordinary `users` write conflicts with the lock; that half-sentence was wrong about `email`, and §6.8.4 gives the corrected set: a `DELETE` and an `UPDATE` of `users.email` collide with it, everything else on the row does not. And under a non-default isolation level the guard's behaviour is a retryable serialization error rather than a wait (C6), so Step 2's tests must assert both, and §15.4 records the deployment's actual default as unverified.

#### 6.8.3 The ceiling: what these four triggers do not protect against

Stated once, plainly, and referenced from §7, §11 and R15 so no reader can take the guardrails further than they go.

| Threat | Stopped by rev 1.3's triggers? | Why / why not |
|---|---|---|
| Application bug: `update`/`deleteMany` on the model, a future code path, a careless migration | **Yes** | The row-level `BEFORE UPDATE`/`BEFORE DELETE` guards fire for *any* role, table owner included; there is no owner exemption from triggers |
| Bulk wipe of the table by a normal session | **Yes, now** | `BEFORE TRUNCATE` fires *"before any truncation happens"* (T1) under an `ACCESS EXCLUSIVE` lock (T3), so the command aborts having removed nothing |
| A row inserted for an account that does not exist, or is being deleted | **Yes, at write time** | The locking `AFTER INSERT` guard (§6.8.2); still no continuous constraint (R19a) |
| `ALTER TABLE … DISABLE TRIGGER` / `DROP TRIGGER`, by whoever owns the table | **No** | *"A disabled trigger is still known to the system, but is not executed when its triggering event occurs"*, and *"You must own the table to use `ALTER TABLE`"*. Supabase gives the project's admin role that ownership; `ENABLE ALWAYS` would not help either, because the same actor can drop the trigger or the table |
| A session with `session_replication_role = replica` | **No** | *"Simply enabled triggers (the default) will fire when the replication role is 'origin' (the default) or 'local'"*, and that setting is reserved to *"superusers and users with the appropriate `SET` privilege"*. Note the symmetry: *"Since foreign keys are implemented as triggers, setting this parameter to `replica` also disables all foreign key checks"* — so a design that used a foreign key instead (§6.7 Options A/C) would fall to the very same lever. This is a reason Option B costs nothing in privilege terms, not a reason to add a fifth mechanism |
| `DROP TABLE`, or dropping/restoring the database | **No** | `DROP TABLE` takes its triggers with it (T3's lock list, §13.5). Recovering from that is a backup/PITR question, which is exactly why §13.0's ledger reconciliation is a hard blocker before anything is applied |
| Storage-level tampering (rewritten data files, restored snapshot) | **No** | No trigger reaches that layer |

**Therefore: no `ENABLE ALWAYS`, deliberately** (invariant 9). `ALTER TABLE … ENABLE ALWAYS TRIGGER` *"will fire regardless of the current replication role"*, which sounds strictly better and is not: a restore or a logical-replication subscriber loading this table runs in a replica-role session precisely so that write-time guards do not fire, and a guard that aborts the load is a worse failure than a guard that a superuser can step around. The bypass it would close requires privileges that already defeat the design in other ways, and it is available to the same role that can simply `DROP TRIGGER`. This is a technical recommendation about mechanism, not a claim that the exposure is acceptable — R15 remains the open question about whether the legal argument needs an anchor outside the database.

**The wording rule for Step 2 and for any future document:** these triggers make tampering require an *explicit act against the guard itself, by a role that owns the table or outranks it*. They are a strong guarantee against ordinary application and migration behaviour, and no guarantee at all against a privileged actor. Nothing in this proposal is to be described — internally or to counsel — as tamper-proof, tamper-evident, immutable against administrators, or WORM storage; if that assurance is ever needed for a legal argument, R15's external anchor is the mechanism, and it is a separate decision.

#### 6.8.4 Rev 1.4: which `users` updates actually collide with the guard

Rev 1.3's fact C3 said that an ordinary `users` column write — it named `role`, `status`, `session_version` and **`email`** — takes `FOR NO KEY UPDATE` and therefore never queues behind the subject guard. Three of those four are right. `email` is not, and the reason matters enough to state on its own.

**The rule, restated precisely.** *Explicit Locking* §13.3.2 defines the `FOR UPDATE`-acquiring update set as columns *"that have a unique index on them that can be used in a foreign key (so partial indexes and expressional indexes are not considered), but this may change in the future"*. That is a test of whether the index **could** be an FK target, not of whether one currently is. Rev 1.3 read it as the narrower question — "nothing references `users.email`, so email is not a key column" — and that reading is not what the sentence says. `FOR KEY SHARE` then blocks *"any `UPDATE` that changes the key values"* (C1), so a column with a qualifying unique index collides with the guard whether or not any foreign key points at it.

**What the actual SupplyHub schema establishes.** Two columns on `users` qualify. `id` is the primary key. `email` is declared `email String @unique` (`prisma/schema.prisma:230`) and realised in the database as `CREATE UNIQUE INDEX "users_email_key" ON "users"("email");` (`prisma/migrations/20261101102412_init/migration.sql:38`) — single-column, non-partial, non-expression, so it passes every exclusion in the sentence above. Those are the only two unique constraints on the table: `users` has exactly two indexes, `users_email_key` and the non-unique `users_role_status_idx` (`migration.sql:41`), and a grep for index and constraint DDL `ON "users"(` across every file in `prisma/migrations` returns nothing else, so no later migration added one. `phone` is nullable and non-unique (`schema.prisma:232`), which is why it stays on the non-conflicting side.

**So the concrete answer.** An `UPDATE "users" SET "email" = …` — the admin edit at `src/features/admin/actions.ts:201-208`, the only post-creation write to that column in `src/` — takes a `FOR UPDATE` row lock, which Table 13.3 shows conflicting with `FOR KEY SHARE`. It **does** collide with the guard, in both directions: an email edit in flight makes an acceptance insert wait, and an acceptance transaction holds the guard's key-share lock until its own commit, delaying the edit. Every other `user.update` site found in `src/` writes only non-unique columns (`name`, `phone`, `role`, `status`, `password_hash`, `session_version`, `email_verified_at`, and the always-written `updated_at`) and so still takes `FOR NO KEY UPDATE`, which C1 says the guard does not block.

**What this changes and what it does not.**

- **Integrity: nothing.** The correction moves the design in the *safe* direction — the guard serialises more than rev 1.3 claimed, never less. The deletion race that rev 1.3 fixed (§6.8.2) stays fixed, `FOR KEY SHARE` remains sufficient for it, and no invariant in §6.7 is weakened. There is no schedule in which an acceptance is recorded against a nonexistent account because of this.
- **Deadlock exposure: none added by this correction.** The email-edit path (`admin/actions.ts:194-216`) is one transaction containing an unlocked `findUnique`, one `user.update` of that same row, and one `audit_logs` insert — it wants exactly the row the guard already holds, so the two transactions wait rather than cycle, and §6.8.2 answer 4's no-cycle observation stands. What rev 1.4 does **not** re-derive here is the lock a *referential* insert takes on its parent row: `audit_logs.actor_id` is a real foreign key to `users.id` (`schema.prisma:795`), so an audit insert also touches the acting admin's row, and the pages cited in §1 do not settle that mode. It cannot be more restrictive than the guard's own `FOR KEY SHARE` without rev 1.3's whole analysis changing, so it is not the collision this section corrects; it is folded into V5 as something the scratch-database pass should observe, and it stays under the existing caveat that answer 4 describes today's paths rather than proving a theorem (R20(d)).
- **Contention: one real writer.** The collision surface is exactly one admin action against one row, in a short transaction with no external call inside it (§13.4). At §8.4's stated volume this is not a performance issue; it is a correctness statement about a lock that Step 2 must not later assume is free, and it becomes material only for a bulk back-fill, which R20 already routes to its own design task.
- **Do not build on the non-conflict.** The manual appends *"but this may change in the future"* to the definition of the key-column set. Any future reasoning of the form "this write is fine because it is not a key update" must re-check the index inventory rather than inherit §6.7's invariant 10 as a permanent property.

**What remains unverified without database execution.** The conclusion above is derived from the manual's wording plus the repository's own DDL; it has **not** been observed. The PostgreSQL source hunt described in §1 did not locate the implementing function, so no code-level confirmation exists in this document. A two-connection `pg_locks` observation on a scratch database — email `UPDATE` in one session against an acceptance insert holding the key-share lock in another — is recorded as **V5** in §15.5, and §12's integration case 7 is written so that it fails loudly if the assumption is ever wrong in either direction.

**Decisions still requiring approval, unchanged by rev 1.3 and rev 1.4:** the seven items in §6.5, plus §6.7's Option B approval — remain exactly as listed above. Rev 1.3 adds no new business, legal or policy question; R20 is a technical consequence to note, and §15.4's isolation-level item is a verification task, not a decision. Rev 1.4 adds none either: it corrects one lock-mode statement and the test that asserted it.

---

## 7. Append-only strategy

Three layers, cheapest first, each with what it does and does not buy:

1. **Shape.** No `updatedAt`, no `deletedAt`, no status column; `@@unique` makes "the same agreement twice" impossible rather than merely unusual. Prisma exposes `update`/`deleteMany` on every model regardless, so shape alone is not a guarantee.
2. **Code path.** One writer (`recordLegalAcceptances`), inside a transaction, using `create` only; never `update`; never exposed through a generic admin form. Mirrors how `AuditLog` is handled today: 53 `recordAuditEvent` call sites, all inside `$transaction`, and the only `audit_logs` mutations in the whole repository are `deleteMany` calls in two integration-test cleanups.
3. **Database guardrail.** Four triggers built on two functions — one mutation-rejection function that three of them share, and one subject guard — using the same technique already live in this database as `courier_applications_no_self_review`, `courier_documents_no_self_review`, `delivery_companies_no_self_review` (verified in `pg_trigger`), whose migration header states the rationale: "application code already enforces the same rules, but races and future code paths must not be able to break" them. Rev 1.2 makes the mutation guards **unconditional**, which is only safe because the table has no foreign key in either direction (§6.7). Rev 1.3 adds the statement-level `TRUNCATE` guard that the row-level pair cannot substitute for, and makes the subject guard a **locking** read; both findings and their sources are in §6.8.

```sql
CREATE FUNCTION "legal_acceptances_reject_mutation"() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'legal_acceptances_immutable';
END;
$$ LANGUAGE plpgsql;

-- Rev 1.2: NO "OF" column list and NO "WHEN" clause. Every column of every row is frozen against
-- every role. This is expressible only because the table declares no foreign key and nothing
-- references it, so no referential action can ever issue an UPDATE or DELETE here that this trigger
-- would obstruct (ddl-constraints §5.5.5, triggers §37.1). Rev 1.1 needed the exception because it
-- gave Postgres a "user_id" to write; rev 1.2 removes the write, not the guard.
CREATE TRIGGER "legal_acceptances_no_update"
    BEFORE UPDATE ON "legal_acceptances"
    FOR EACH ROW EXECUTE FUNCTION "legal_acceptances_reject_mutation"();

-- Nothing removes evidence row by row, from any path, including a migration or an admin form.
CREATE TRIGGER "legal_acceptances_no_delete"
    BEFORE DELETE ON "legal_acceptances"
    FOR EACH ROW EXECUTE FUNCTION "legal_acceptances_reject_mutation"();

-- Rev 1.3, facts T1/T2: "TRUNCATE will not fire any ON DELETE triggers that might exist for the
-- tables", and a TRUNCATE trigger can only be FOR EACH STATEMENT, so the pair above does not cover
-- a bulk wipe. All BEFORE TRUNCATE triggers fire "before any truncation happens", under the
-- ACCESS EXCLUSIVE lock TRUNCATE takes (fact T3), so the command aborts with nothing removed.
-- Reusing the row-level function is valid only because it never reads NEW or OLD — both are
-- "null in statement-level triggers" — and aborts by raising, whose return value is ignored
-- but which can still "abort the entire operation" (fact T5, plpgsql-trigger §41.10.1).
CREATE TRIGGER "legal_acceptances_no_truncate"
    BEFORE TRUNCATE ON "legal_acceptances"
    FOR EACH STATEMENT EXECUTE FUNCTION "legal_acceptances_reject_mutation"();

-- All four stay in the default, simply-enabled state: no DISABLED, no ENABLE REPLICA, and no
-- ENABLE ALWAYS, for the load-and-restore reasons recorded in §6.8.3 (invariant 9).

-- The one job the dropped foreign key still has to do, done the way PostgreSQL documents it: a
-- one-time cross-row check at insertion (ddl-constraints §5.5.1) rather than a continuously
-- maintained constraint. It never fires on an account deletion, and pg_dump restores data before
-- triggers, so a restore is not blocked. Declared VOLATILE (the default): triggers §37.2 says a
-- STABLE or IMMUTABLE trigger function cannot see the calling command's own changes, which would
-- break the registration flow where "users" and the acceptance row are written in one transaction.
CREATE FUNCTION "legal_acceptances_require_subject"() RETURNS trigger
AS $$
BEGIN
    -- Rev 1.3, facts C1-C4: the old "IF NOT EXISTS (SELECT 1 FROM users …)" was a plain snapshot
    -- read, which takes no row lock ("Row-level locks do not affect data querying", §13.3.2) and so
    -- could pass while a concurrent deleteAdminUserAction removed the account it names (§6.8.2).
    -- FOR KEY SHARE conflicts with the FOR UPDATE that a DELETE must take, and with any UPDATE
    -- that changes a key value. On users that is id (users_pkey) and email (users_email_key,
    -- 20261101102412_init/migration.sql:38): §13.3.2's test is whether a unique index *could*
    -- back a foreign key, not whether one does, so the admin email edit at admin/actions.ts:201
    -- does collide with this lock (rev 1.4, §6.8.4). A write touching neither column — name,
    -- phone, role, status, session_version, password_hash, email_verified_at, updated_at — takes
    -- FOR NO KEY UPDATE, which the same passage explicitly does not block. Requires UPDATE
    -- privilege on at least one column of users (sql-select, The Locking Clause; fact C7); the
    -- app role has it as table owner.
    PERFORM 1 FROM "users" u
        WHERE u."id" = NEW."subject_reference"
        FOR KEY SHARE;

    -- PERFORM, not a bare SELECT: §41.5.2 rejects a row-returning command without INTO inside a
    -- function body, and sets FOUND true only when the query produced at least one row.
    IF NOT FOUND THEN
        RAISE EXCEPTION 'legal_acceptances_unknown_subject';
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql VOLATILE;

CREATE TRIGGER "legal_acceptances_subject_exists"
    AFTER INSERT ON "legal_acceptances"
    FOR EACH ROW EXECUTE FUNCTION "legal_acceptances_require_subject"();
```

**No exceptions, and no hole.** Rev 1.1 needed one deliberate exception — `user_id` had to stay writable so Postgres could null it — and §6.7 shows that the exception was the vulnerability, because the database cannot tell that write from a tampering one. There is now no column, no role and no statement that is permitted to change a row: who, in what capacity, which document, which version, which words, which language, when, and the subject itself are all frozen together, and the freeze covers the bulk path too. §12 asserts the whole row is unchanged after an account deletion, not merely its row count.

**The two paths rev 1.2 left open, and what closes them.** Per row, the guards were complete; per *statement*, they were not. `TRUNCATE` never raises a row-level trigger, so one statement could empty the table without touching `legal_acceptances_no_delete` (fact T1) — the statement-level `BEFORE TRUNCATE` guard is the documented mechanism, and it runs before any truncation happens under an exclusive table lock (T3). And the subject guard, as written, proved existence *as of a snapshot* rather than *as of the commit*, which a concurrent deletion slips through (facts C1-C4) — the `FOR KEY SHARE` read makes the two transactions serialise on the one shared row, in both directions. §6.8.2 works both schedules through and states what each outcome looks like; R20 records the residual contention and isolation-level consequences.

**One free benefit of having no foreign key.** Because nothing references this table, `TRUNCATE "legal_acceptances"` can only be issued by naming the table, and **no `TRUNCATE … CASCADE` aimed at any other table can ever include it**: `CASCADE` follows *"foreign-key references to"* the named tables, and `RESTRICT` — *"Refuse to truncate if any of the tables have foreign-key references from tables that are not listed in the command. This is the default"* — is what would otherwise be required (fact T4). Had rev 1.1's `user_id` edge survived, `TRUNCATE "users" CASCADE` would have wiped the evidence table in the same statement, silently. This is a second, independent technical reason for §6.7's Option B, and it was not in rev 1.2's argument.

**Honest limits.** The four triggers bind **ordinary SQL behaviour, for every role, including the table owner** — nothing exempts an owner from a trigger. They do not bind anyone able to change the guard: `ALTER TABLE … DISABLE TRIGGER` or `DROP TRIGGER` (*"You must own the table to use `ALTER TABLE`"; "A disabled trigger is still known to the system, but is not executed when its triggering event occurs"*), `DROP TABLE` (which takes the triggers with it), a superuser's toggling of internally generated constraint triggers, or a session that sets `session_replication_role` to `replica`, since *"Simply enabled triggers (the default) will fire when the replication role is `origin` … or `local`"* — a setting restricted to *"superusers and users with the appropriate `SET` privilege"*, and one that also *"disables all foreign key checks"*, so a keyed design would fall to the same lever (§6.8.3). On this deployment, the Supabase admin role holds all of those. **The trigger set therefore protects against application bugs, migrations and future code paths, not against a determined or privileged insider, and it is not tamper-evidence in the storage sense: no claim of an absolute, tamper-proof or WORM guarantee is made anywhere in this document.** A genuine tamper-evident claim needs an external anchor (WORM storage, a signed daily digest, or replication of this table to a second account) — out of scope, recorded as R15 for whoever needs that assurance in a legal argument. `REVOKE UPDATE, DELETE` from the app role is **not** offered as an alternative, and rev 1.2 made the reason stronger: the app connects as the table owner on Supabase, so a revoke is either ineffective or self-breaking — which is exactly why the *privilege-based* half of Option A in §6.7 was not relied upon. Unlike that option, the triggers above bind whichever role connects, owner or not, until the trigger itself is dropped.

**One structural condition.** The unconditional `BEFORE UPDATE`/`BEFORE DELETE` guards are safe **only while nothing references this table**. If a later migration adds a foreign key to or from `legal_acceptances` with `ON DELETE CASCADE`/`SET NULL`, Postgres' own referential action would fire these triggers and abort the parent's statement — the precise hazard §37.1 warns about, and the same hazard that makes `ENABLE ALWAYS` on a keyed design self-defeating. §12's schema-text guard is therefore not cosmetic, and R19 records the risk.

Rollback of the **schema objects** is unaffected: `DROP TABLE` removes its own triggers and function dependencies, so §13.5's sequence stays reversible while the table is empty. Once rows exist, "rolling back" is no longer a schema operation at all — it is the erasure decision reserved in §6.5.

---

## 8. Server-side validation design

### 8.1 The rule, applied literally

> Never trust a user ID, role, document version or hash supplied directly by an untrusted client.

The proposed write path takes **no** identity, role, version, hash, source or timestamp from `FormData`. The only client-supplied field in the whole design is a per-document checkbox proving the person ticked it, and even that is interpreted as "the flow's required set was affirmed", not as data.

| Field | Authoritative source | Client input |
|---|---|---|
| `subjectReference` | copied from the actor resolved by `getSessionActor()` (`session.ts:70`) / the guard already on the route — one write, one identity, no client involvement (§6.3, §6.7). Rev 1.1's second column, `userId`, is gone | none |
| `roleAtAcceptance` | derived by a pure function from the session actor + `vendors`/`courier_profiles` rows read in the same transaction | none |
| `documentCode` set | `documentsRequiredFor(role)` filtered from `legalDocuments[].appliesTo` | none |
| `documentVersion` | `registry.version` at write time | none |
| `documentFingerprint` | `legalDocuments[].fingerprint` (server-only `node:crypto`) | none |
| `locale` | the server-resolved locale (`getServerI18n()`, cookie → `Accept-Language` → default) | none |
| `source` | which action is executing | none |
| `acceptedAt` | `new Date()` on the server | none |
| the tick itself | `formValue(formData, "legalTerms") === "true"` etc. | **this only** |

Because there is no client-supplied evidence field, the classic forgeries are structurally impossible rather than validated away: nobody can claim an old version, invent a hash, name another user, or assert a capacity they do not hold.

### 8.2 Role derivation (single pure function)

```
legalActorRoleFor(actor: Actor, links: { vendorId?: string|null; courierVendorId?: string|null }): LegalActorRole
  flow = SELLER_SIGN_UP | SELLER_VERIFICATION  -> SELLER
  flow = COURIER_APPLICATION                   -> links.courierVendorId ? SELLER_MANAGED_AGENT : INDEPENDENT_AGENT
  flow = BUYER_SIGN_UP                         -> BUYER
  flow = ACCOUNT_SETTINGS                      -> the caller must pass the capacity it verified,
                                                  and the service re-checks it against the actor's
                                                  own vendor/courier rows before writing.
  ADMIN | DELIVERY_COMPANY                     -> throw: no drafted document applies (§14 R5)
```

Re-checking a capacity claimed from `ACCOUNT_SETTINGS` against the actor's own rows is the one place a client could otherwise name a role, so the service does not accept a claimed capacity it cannot independently confirm.

### 8.3 The publication gate

The service must refuse to record an acceptance unless the document is `status === "PUBLISHED"`. Consequences, all desirable:

- No acceptance can ever be recorded against a draft, which is the framework's own §XIII rule and the reason `effectiveFrom` is `null`.
- Today all eight are `DRAFT_UNPUBLISHED`, so **the feature is inert on day one**: Step 2 can be built, unit-tested with fixtures, and integration-tested against a temporary `PUBLISHED` fixture row in `TEST_DATABASE_URL`-style tests — with **zero production rows** until counsel signs off and `registry.ts` changes in a reviewed commit.
- It also removes any temptation to record acceptance for someone who never saw the text: the UI control and the gate share one source of truth.

Companion requirement: when `status` flips, `terms-of-service.en.ts:73` ("SupplyHub does not yet record acceptances") and the registry blocker at `registry.ts:177` become false and must be reworded in the same change. `legal-content-guardrails.test.ts` is the right home for that assertion.

### 8.4 Duplicates, races and idempotency

Write with `create`; catch P2002 through the existing `isUniqueConstraintError` shape (`identity/actions.ts:43`) and return success — a double click or back-button resend is the same act, not an error. Never `upsert` (it would imply an update of evidence) and never conditional-update, so the flow does not need the `updated.count !== 1` guard that `onboarding-actions.ts:412-428` requires. One row per document, all-or-nothing with the surrounding transaction, is enough: a person who ticked three boxes and hit submit twice gets three rows, not six.

Rate limiting: add one `AUTH_RATE_LIMITS` entry (e.g. `legalAcceptanceByUser`, per-hour) in `src/server/security/auth-rate-limits.ts`, consistent with `identitySubmitByUser` and `signUpByEmail`, so an authenticated session cannot spam the table. Volume is otherwise trivial: rows ≈ users × documents × capacities ≈ 3 × 8 today.

**The races this design now has to distinguish, not just absorb.** §6.8.2 changed what a failed write can look like, so Step 2 must handle four distinct database outcomes rather than collapsing them into "P2002 means success":

| Outcome | Meaning | Required handling |
|---|---|---|
| `P2002` on the composite unique | the same act, twice | idempotent success, as above |
| `legal_acceptances_unknown_subject` | the account this acceptance names is gone, or is being deleted right now (§6.8.2, case 5) | let the surrounding transaction roll back; report a **retriable conflict** — never "recorded", and never a silent skip of the document set |
| `legal_acceptances_immutable` | a code path tried to mutate evidence | a bug, not a user-facing state: log and fail loudly; it cannot be produced by an insert |
| `40001` / *"could not serialize access due to concurrent update"* | the lock in the guard met a deletion under a non-Read-Committed level (fact C6) | retry the **whole transaction**, bounded, because the prior snapshot is void; never retry only the failing insert |

The wait behind a deletion — or, since rev 1.4, behind an admin `email` edit of the same account, which takes the same `FOR UPDATE` mode (§6.8.4) — is bounded by the deployment's `lock_timeout` (§19.11.1: *"Abort any statement that waits longer than the specified amount of time while attempting to acquire a lock on a table, index, row, or other database object"*). No code in this repository sets an isolation level (§1), so the server default applies and the deployment's actual default is recorded as unverified in §15.4 — which is precisely why the retry path must exist before the gate opens rather than after the first production collision. Neither wait is a new outcome row above: an email edit that wins does not delete the account, so the guard's locking read still finds the row and the acceptance commits after the edit finishes.

### 8.5 The presentation and evidence workflow

A tick is the person's **assertion** that they agree. On its own it proves nothing about what was put in front of them: a checkbox can be ticked beside a stale label, beside text that has since changed, or beside a document that was never served. The record this design writes is not "they ticked a box"; it is *"the server had published version V of document D with fingerprint F, the server presented that document to this authenticated subject in locale L at server time T, and the subject asserted agreement."* Seven workflow rules make that sentence true, each with the mechanism that enforces it:

1. **Accessible before it is acceptable.** The control set is generated server-side from the same registry entries that will be written: `documentsRequiredFor(role)` → `findLegalDocument(code)` → the `/legal/<slug>` link the control carries. A document with no body has no `slug`, no rendered page and therefore no control — there is nothing to tick beside. `/legal/[slug]` is a server component that resolves the document before rendering (`src/app/(storefront)/legal/[slug]/page.tsx`), so presentation and record draw from one source, not two.
2. **The UI names what is being accepted.** `LegalDocumentView` already renders the identifying block: title, `Version`, `Status`, `Effective from`, `Applies to`, and the `Text fingerprint` (`src/components/legal/legal-document.tsx:52-82`, labels translated in all five dictionaries). Step 2's control must repeat the same title **and version** and link to that page, so the agreement is identifiable at the point of the tick, not only one navigation away. The displayed fingerprint is deliberately the first 12 characters (`registry.ts:223-225`); the stored value is the full SHA-256, and a test asserts the on-screen label is exactly that prefix — so what the person saw and what the record says provably refer to the same digest.
3. **The server, not the client, decides what is current.** On submit, the service reads the live registry for `code → { version, status, fingerprint }` and writes **those** values (§8.1). No `documentVersion` or `documentFingerprint` field is read from `FormData`, so "the client cannot determine the authoritative version" is a structural property, not a validation rule that could be forgotten in a later refactor.
4. **Publication is a precondition, checked on the server.** If `status !== "PUBLISHED"`, the write is refused: no row, a field-level error, and the surrounding account mutation does not commit (§8.3). A draft can therefore never produce evidence, and a form cannot pre-empt counsel.
5. **Time comes from the server clock.** `acceptedAt = new Date()` inside the request handler, `createdAt` from `@default(now())`; neither is a client value (§4.3).
6. **Identity and capacity come from the session, not the form.** `subject_reference` is taken from `getSessionActor()` — the single identity column rev 1.2 settled on (§6.7); `roleAtAcceptance` is derived by the pure function against the actor's own `vendors`/`courier_profiles` rows read in the same transaction (§8.2). The database separately proves at insert time that the id names a live account — and holds that account's row lock while it does, so the proof is about the commit and not about a stale snapshot (§7's `legal_acceptances_subject_exists`, §6.8.2).
7. **The stored tuple must be re-identifiable later.** `document_code + document_version + document_fingerprint` is self-contained evidence: it still means the same thing after the registry moves to `1.1`, after a Git rollback, and after the account has been deleted (§6.3). `FINGERPRINT_HISTORY` (§5) is what maps a stored fingerprint back to the reviewed text for that version, and the immutability trigger is what stops the stored text being quietly re-labelled.

**A status-aware document view is a prerequisite, not a nicety.** `legal-document.tsx:60-62` renders the `Status` value as a hard-coded `t("legal.statusDraft")`, and the two draft notices below it (`:85-93`) render unconditionally — correct for every document today, and wrong the moment one is `PUBLISHED`. Without that change, the platform would accept agreement to a page still labelled "Working draft", which defeats rule 2 above. Step 2 must make the status strip and the notices follow `legalDocument.status`, and must reword `legal.fingerprintNote` — which currently states, in the interface, *"No acceptance record exists today, and the mechanism that would store one has not been approved"* — in the same reviewed change that opens the gate, alongside the ToS sentence at `terms-of-service.en.ts:73` (§8.3).

**What the record cannot claim, and will not be described as claiming.** The server can prove the document was available, current, published and identified at the moment of the tick. It cannot prove the person read it, and no additional instrumentation would honestly establish that either. Two explicit non-goals follow from the brief's "do not introduce unnecessary tracking or additional personal data collection":

- **No reading-behaviour telemetry** — no dwell time, scroll depth, per-view counts, "time on page", or accept-without-scroll enforcement. They add a monitoring surface, they are trivially defeated, and they do not make the agreement more defensible.
- **No new personal data.** No IP address, no user agent, no device identifier, no cookie state (§3.7: none of these is collected anywhere today, and the repository explicitly distrusts user-agent strings). `subject_reference` is not new data — it is the internal UUID the record already had, kept in the row instead of in a foreign key. No name, email, address or contact value is stored here, and none can be derived from this table alone (§6.5 items 4-6).
- **No browser consent technology.** This workflow records agreement to documents; it is not a cookie-consent mechanism, and §X of the framework stays withheld pending the audit review the owner is still deciding on.

If counsel later decides the evidentiary story needs more — a timestamp anchored outside the application database, or a signed digest of the day's acceptances — that is R15's external anchor, and it is a distinct decision from collecting more data about the person.

### 8.6 Marketing consent stays out

There is no marketing-consent mechanism in the app (verified: no `marketing|newsletter|promo` consent field in code or schema), so nothing here can be confused with one. The rule constrains Step 2's UI: a legal-acceptance control must never be bundled into a checkbox that also opts someone into communications, must default to unchecked, and any future marketing preference needs its own table or column so its state can change without touching immutable evidence.

---

## 9. API and service architecture

Proposed placement, following the existing layout (domain code lives under `src/server/<domain>/`; `src/lib/**` holds only config/logging/navigation/react/security/utils and no domain logic):

```
src/server/legal/
  acceptance.ts      // "server-only". recordLegalAcceptances(tx, { actor, role, source, locale, codes? })
                     //                    findLegalAcceptances(subjectReference)
                     //                    outstandingLegalAcceptances(actor)
  requirements.ts    // documentsRequiredFor(role): LegalDocumentCode[]  — filters legalDocuments.appliesTo
  actor-role.ts      // legalActorRoleFor(...) — pure, unit-tested
src/features/legal/actions.ts        // recordLegalAcceptancesAction (account-settings flow)
src/features/legal/legal-acceptance-form.tsx  // per-document controls, unchecked by default
```

**No REST route is proposed.** The repository's 15 route handlers are for documents, exports, health and a webhook; every state change is a Server Action. A new `POST /api/legal/acceptance` would create a second, less-protected way to write evidence — an attacker's surface rather than a feature.

Design notes:

- `recordLegalAcceptances` takes the **`Prisma.TransactionClient`** as its first parameter, exactly like `recordAuditEvent`, so an acceptance can only ever be committed together with the account/role change it belongs to.
- The service writes one `AuditLog` row per acceptance (`LEGAL_DOCUMENT_ACCEPTED`, `targetType: "legal_acceptance"`, `targetId: <row id>`, `metadata: { code, version, locale, source, fingerprint }`) inside the same transaction, so the table is never the only copy of the fact.
- `outstandingLegalAcceptances(actor)` is the read used by UI and gates. It must be a server component/action read, not a client fetch, to keep the registry server-only.
- Evidence reporting is a **separate read** from the account read, keyed on `subject_reference` and joined to nothing: there is no `user_id` column any more (§6.7), so the rev 1.1 hazard — a report that filters `user_id IS NOT NULL` and silently hides preserved records — is now structurally unavailable, and the requirement that survives is the one in §6.6: **no read path may assume an acceptance row can be joined to `users`.** Nothing in Step 2 needs the reporting read; it is listed so Step 3's admin surface does not invent one casually (R18).
- If Step 2 gates flows, the enforcement point is a guard-adjacent check called from the action that performs the mutation (checkout, order placement, listing publish, courier availability), *not* middleware — middleware cannot see the registry and would couple every request to a database read. Note the existing conventions that must be respected during any such wiring: `cacheComponents: true`, `partialPrefetching: true`, `instant = false` on affected pages, and the React `cache()`-wrapped session read in `session.ts:24-27,70`.

---

## 10. Registration and existing-user integration map

Read-only analysis. **Nothing below was changed.** "Insertion point" means the transaction that Step 2 would extend.

| # | Journey | Files and lines | Insertion point | Notes |
|---|---|---|---|---|
| 1 | **Buyer registration** | `src/app/(auth)/sign-up/page.tsx` → `src/components/auth/sign-up-form.tsx` → `identity/actions.ts:104-185` | wrap `user.create` (:153) in a `$transaction` with the acceptances | No terms control exists today (§3.5). Role `BUYER`; required set = `TERMS_OF_SERVICE`, `BUYER_TERMS`, `PRIVACY_POLICY`, `REFUND_CANCELLATION_POLICY`, `ACCEPTABLE_USE_SECURITY_POLICY`, `DISPUTE_RESOLUTION_POLICY` (all documents whose `appliesTo` includes `BUYER`). |
| 2 | **Seller registration** | `seller-account-step-form.tsx:43,74` → `signUpAction` (:139/:144) → `registration.ts:53-72` | inside the existing `$transaction` at registration.ts:61 | Already transactional with `vendor.create` — the cleanest insertion point in the codebase. Role `SELLER`. |
| 3 | **Seller verification / onboarding** | `verification-summary.tsx:129-141` → `onboarding-actions.ts:315-440` | inside `$transaction` at :404, next to the guarded `updateMany` and `recordAuditEvent` :430 | Keep `consent` (accuracy) and add separate legal controls (§3.4). |
| 4 | **Delivery partner registration** | `courier-register/\*`, `courier-review-step-form.tsx:105-121` → `courier-onboarding-actions.ts:648-725` | merge `submitCourierApplication` (:693) and `user.update { role: "COURIER" }` (:703-706) into one transaction, then add acceptances | Today those two are separate writes: a courier can be approved-role with no application state, and would equally end up with no acceptance record. **Step 2 should not add a third unguarded write beside them.** Role: `vendorId` on `CourierProfile` decides `SELLER_MANAGED_AGENT` vs `INDEPENDENT_AGENT`. |
| 5 | **Delivery company / drivers** | `delivery/actions.ts:802-833` → `server/delivery/companies.ts:51-106`; drivers individually at companies.ts:131,259; `DeliveryCompanyDriver.accepted_at` | none proposed | No drafted document applies to the `DELIVERY_COMPANY` capacity (§14 R5). The driver `accepted_at` precedent proves the right pattern is *individual* acceptance, not a company-wide tick. |
| 6 | **Social / OTP-created accounts** | `auth/config.ts:95-152` → `oauth-accounts.ts:134`; intent role only | a first-login acceptance step, not the callback | Writing evidence from inside an Auth.js callback would couple legal records to auth failure modes. |
| 7 | **Existing user accepting an updated document** | `account/settings/page.tsx:215-241` (the `id="legal"` section) → new `features/legal/actions.ts` | new action, `source: ACCOUNT_SETTINGS` | Needs a re-acceptance surface plus, if the owner wants it blocking, per-action checks in checkout/orders/listings. JWT is re-read from the database on every request (`config.ts` jwt callback), so a role change is visible promptly; `sessionVersion` can revoke sessions the same way §14 R11 discusses. |
| 8 | **User declines** | new UI, no persistence today | `AuditLog` with `LEGAL_DOCUMENT_ACCEPTANCE_DECLINED` + a returned field error | A refusal is *not* an acceptance row; the table's semantics stay "a row exists ⟺ they agreed". Decline handling per flow is an owner decision (§14 R10). |
| 9 | **Already accepted the current version** | `findLegalAcceptances(subjectReference)` | read path only | UI shows the set as satisfied; a repeat submit is an idempotent P2002 no-op (§8.4). A version bump yields a new row for the same document and the old row remains. |

Where the checks belong: **inside the mutation action, not in a page.** A client-side disabled button is a courtesy; the acceptance write must sit in the same transaction as the account/role mutation so that "no agreement ⟹ no account of that type" is enforced by the database commit, which is the only enforcement the architecture can actually guarantee.

---

## 11. Security and abuse-case analysis

| Attack / failure | Outcome under this design |
|---|---|
| POST a forged `userId`, `subjectReference`, `role`, `version` or `fingerprint` in the form | Ignored: none of those fields is read. `subject_reference` is copied from the session actor, and §7's insert-time trigger separately rejects a value that names no live account — including one being deleted in another transaction (§6.8.2). Forged values cannot reach the table. |
| Tick the box but never see the document | Blocked by the publication gate + per-document controls that link to the rendered page; the registry's own `appliesTo` decides what is presented and what is recorded, from one source. |
| Accept as another role (a buyer claiming `SELLER` terms to skip a later step) | `roleAtAcceptance` is derived from the actor's own `vendors`/`courier_profiles` rows in the same transaction; a capacity that cannot be confirmed throws. |
| Replay of a submission after counsel changes the text | Impossible to record the *old* version: the service always reads the live registry, so a resubmitted form records the current version — which is the correct legal answer, and the reason the version must not come from the client. |
| Double submit / back button / two tabs | Composite unique + P2002 → idempotent success. No duplicate, no update of evidence. |
| Direct `UPDATE` of evidence from a future code path or a mistaken migration | Rejected by the **unconditional** `BEFORE UPDATE` trigger (§7). Rev 1.2 removed the one column that rev 1.1 had to leave writable (§6.7), so there is no longer a legal update to hide inside. |
| Silently **unlink or reassign the subject** — `UPDATE "legal_acceptances" SET "user_id" = NULL` (or another id) while the account lives, the gap this review found | **Impossible under rev 1.2:** the column does not exist, and any `UPDATE` of any column raises `legal_acceptances_immutable`. Under rev 1.1 the database could not have blocked it — the referential `SET NULL` and the hostile write are the same ordinary `UPDATE` as far as any trigger can see (§6.7) |
| Direct `DELETE` of evidence, by any path | The unconditional `BEFORE DELETE` trigger raises the same exception; dropping the guard remains the honest limit (§6.8.3, R15). |
| Bulk wipe of the table — `TRUNCATE "legal_acceptances"` | **Open in rev 1.2, closed in rev 1.3.** A row-level guard cannot see it: *"TRUNCATE will not fire any ON DELETE triggers that might exist for the tables"*, and a TRUNCATE trigger is *"only FOR EACH STATEMENT"* (facts T1/T2). §7's `legal_acceptances_no_truncate` fires *"before any truncation happens"* under the command's `ACCESS EXCLUSIVE` lock, so nothing is removed (fact T3). |
| `TRUNCATE … CASCADE` aimed at another table, catching the evidence as collateral | **Cannot reach this table:** cascade follows *"foreign-key references to"* the named tables and none points at `legal_acceptances` (fact T4). Had rev 1.1's `user_id` edge existed, `TRUNCATE "users" CASCADE` would have emptied the evidence table in one statement — a second technical reason for §6.7's Option B |
| Acceptance inserted while the same account is being deleted (the `admin/actions.ts:302` race) | **Blocked at the commit point.** The guard's `FOR KEY SHARE` lock collides with the `FOR UPDATE` that `DELETE` takes (facts C1/C2), so either the deletion finishes first and the guard raises `legal_acceptances_unknown_subject` with the whole transaction rolled back, or the acceptance commits first and the deletion then proceeds with the evidence left byte-identical (§6.8.2, cases 5-6). Rev 1.2's unlocked read let both commit |
| A session disables or drops the guards (`ALTER TABLE … DISABLE TRIGGER`, `DROP TRIGGER`, `DROP TABLE`), or runs with `session_replication_role = replica` | **Not blocked, and not claimed to be.** Each needs table ownership or a superuser-equivalent role; the same setting *"also disables all foreign key checks"*, so a keyed design fares no better. §6.8.3 states the boundary and the wording rule that forbids calling this tamper-proof or WORM |
| Admin deletes an account to erase the record | The deletion succeeds and **the evidence survives completely unchanged** — no column is written, because no edge exists (§6.3, §6.7). Erasing the record requires the separate, explicitly approved procedure in §6.5 item 7; under rev 1.1 it could instead have been *faked* by nulling the link, which is why that column is gone. |
| Deleting an account as a way to break the uniqueness constraint and re-accept | Blocked: the composite unique is keyed on `subject_reference`, which the deletion does not touch (§4.3). |
| A later migration or model assumes a per-account join (`user_id`, or `User.legalAcceptances`) | Cannot be written: neither exists. Any consumer of acceptances must query `subject_reference`, which is also what an account-scoped read resolves to today (§6.6, §9). R19 guards the reverse case — a new foreign key added to this table would collide with the unconditional trigger |
| Acceptance recorded beside a label the person could not have read | Addressed structurally: the control set and the link come from the same server-side registry entry that supplies the version and fingerprint, and the gate refuses unpublished documents (§8.5). |
| Instrumenting the reader instead of the record (view tracking, dwell time, IP, user agent) | Excluded by design (§8.5, R4). Adding them would widen the personal-data surface without making the agreement more defensible. |
| Acceptance row written without a matching audit row | Prevented by shape: the service receives a `TransactionClient`, so both writes commit or neither does. Proven by `blockAuditWrites`, which already demonstrates an audit failure rolls a whole transaction back (`tests/integration/checkout.test.ts:28-43`). |
| Flooding the table from a session | Rate-limited per user, like every other authenticated auth write. |
| A draft document being presented as binding | Cannot happen through the gate; the pages already render the draft banner and `noindex`, and `legal-content-guardrails.test.ts` already forbids wording that implies a recorded acceptance. |
| Marketing consent smuggled into the legal tick | Forbidden by §8.6; acceptance rows are immutable, so a revocable marketing preference can never live in this table. |
| Session fixation / cross-site form submission | **Open verification item, not claimed.** Server Actions are same-origin POSTs and every write resolves the actor from the session server-side, but no origin/CSRF posture was verified in this step; it must be checked before Step 2 goes live. |
| Insider editing evidence | The triggers stop every ordinary SQL path, including the table owner's, but not an insider who can alter the guard itself; §6.8.3 tabulates exactly which privileges escape and R15 records the external-anchor option. No claim of absolute tamper-evidence is made |
| XSS exfiltrating evidence | Reads go through the existing CSP (`next.config.ts`, currently `Content-Security-Policy-Report-Only`) — unchanged by this step; the evidence table is server-read only, so no acceptance data is exposed to any client bundle. |

---

## 12. Test strategy

**Unit (vitest, `tests/unit/legal-acceptance-*.test.ts`)**

1. `documentsRequiredFor` returns exactly the registry documents whose `appliesTo` includes the role — and returns `[]` for a role no document covers.
2. Role-derivation matrix: `CUSTOMER`→`BUYER`, `VENDOR`→`SELLER`, `COURIER` with null `vendorId`→`INDEPENDENT_AGENT`, with `vendorId`→`SELLER_MANAGED_AGENT`, `ADMIN`/`DELIVERY_COMPANY`→throw.
3. The service refuses every `DRAFT_UNPUBLISHED` code, and refuses an unknown code (drift guard between `LegalDocumentCode` and `registry.ts`) — **and a schema-text test asserting the enum labels equal the registry codes**, so adding a document without an enum label fails CI.
4. Fingerprint equality: the persisted value is `documentFingerprint(body)`, not a client value; a whitespace-only reformat must not change it (already guaranteed by `canonicalText`'s `\s+` normalisation, so assert it).
5. P2002 → no-op success; a mocked prisma `update`/`delete` call must never occur (assert on the client stub).
6. One audit event per acceptance, written with the same transaction client.
7. i18n parity: any new key must land in all five dictionaries — already enforced by `tests/unit/i18n.test.ts`.
8. A schema-text guard that `LegalAcceptance` has **no** `email`, `name`, `ip`, `address`, `userAgent` or `updatedAt`/`deletedAt` field, that it declares **no** `@relation` or relation field in either direction, and that **no other model in the file references it** — the machine-readable statement of "no additional personal data collection" (§8.5), of "one identity column, no link" (§6.7 invariant 1), and of the condition that keeps §7's unconditional trigger from ever blocking a referential action (R19).

**Integration (real Postgres, `tests/integration/legal-acceptance.test.ts`)**

Follow the existing pattern exactly: `describe.runIf(Boolean(process.env.TEST_DATABASE_URL))` with a direct `new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 5 }) })`, its own rows created and cleaned up, like `checkout.test.ts:14,45-49`. **Never against the live Supabase database** — production `DATABASE_URL` is live, and `npm run test` leaves these suites skipped because `TEST_DATABASE_URL` is unset. Assert, one case each:

1. duplicate insert rejected (subject-keyed unique);
2. `UPDATE` of **any** single column is rejected by `legal_acceptances_no_update` — one case per column, so a future contributor cannot quietly re-add an exception (rev 1.1's design needed a test that a `user_id`-only update *succeeds*; rev 1.2 has no such column, and the schema-text unit test in the list above is what proves it is absent);
3. `DELETE` rejected by `legal_acceptances_no_delete`;
4. `TRUNCATE "legal_acceptances"` rejected by `legal_acceptances_no_truncate`, the rows still present and unchanged after the failed statement, **and** a control `TRUNCATE` of an unrelated scratch table in the same database still succeeding — so the guard is proven table-scoped rather than accidentally session-wide. This case is what rev 1.2 could not pass: its row-level pair never fires for `TRUNCATE` (facts T1/T2);
5. deleting the owning `users` row (the admin path's actual final statement) **succeeds, leaves the acceptance row count unchanged, and leaves every column byte-identical** — nothing in the table is written by the deletion at all. This is the regression test for both rev 1's `Restrict` defect and rev 1.1's writable-link defect;
6. the insert-time guard: an acceptance row whose `subject_reference` matches no `users` row is rejected by `legal_acceptances_subject_exists`, **and** the same insert succeeds when the `users` row was created earlier in the *same* transaction — the registration shape §10 rows 1-4 depend on, the reason the function is `VOLATILE` (§7), and the case that proves the new `FOR KEY SHARE` read never blocks a transaction on its own uncommitted row — a transaction always sees and may lock what it inserted itself, so the guard is granted immediately there;
7. **the two-connection concurrency cases (§6.8.2).** These need a second client (`max: 2` or more on the adapter) and belong to the same `TEST_DATABASE_URL`-gated suite — never the live database:
   - **acceptance wins:** A inserts an acceptance and stays inside its transaction; B issues the deletion's final `user.delete` and blocks; A commits; B then completes. Assert the acceptance row survives byte-identical (case 5's assertion, this time under concurrency) — this proves the guard is a wait and not a veto (fact C5), so §10's admin deletion stays available.
   - **deletion wins:** B holds the row (`SELECT … FOR UPDATE` on the `users` row, or its own in-flight deletion) and commits; A's insert then raises `legal_acceptances_unknown_subject`, A's whole transaction rolls back, and no acceptance row exists. This is the schedule rev 1.2's unlocked read permitted (facts C4, §6.8.2's table).
   - **no false serialisation on a non-key write:** while A holds the guard's `FOR KEY SHARE` lock, an ordinary `UPDATE "users" SET "role" = 'COURIER' …` (or a `name` / `phone` / `status` / `session_version` / `password_hash` / `email_verified_at` write) by B completes **without waiting** — the direct test of fact C3's second half, and the only thing that keeps a legal-acceptance insert from quietly stalling profile writes.
   - **the key-column write does wait (rev 1.4, §6.8.4):** the same setup with `UPDATE "users" SET "email" = … ` by B **blocks** until A commits, because `users_email_key` makes email a key value and the update therefore takes `FOR UPDATE`. Assert the wait, not the outcome: the edit must still succeed afterwards with the row otherwise unchanged. If this case ever completes without waiting, the manual's key-column rule changed and §6.8.4's reasoning must be redone.
   - **isolation-level behaviour:** repeat one of the two cases under `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ` and assert the documented serialization error arrives (fact C6) so Step 2's retry path (§8.4) is exercised, not assumed. Record the deployment's own default as unverified (§15.4).
8. a later `users.role` change leaves history intact;
9. two capacities can accept the same document, and the same subject cannot accept it twice;
10. version bump creates a new row;
11. a re-registered account (new UUID) cannot inherit or bypass an existing subject's unique key;
12. **the trigger set is what §7 says it is,** read straight from the catalog: `SELECT tgname, tgtype, tgenabled FROM pg_trigger WHERE tgrelid = 'legal_acceptances'::regclass AND NOT tgisinternal` returns exactly `legal_acceptances_no_update`, `legal_acceptances_no_delete`, `legal_acceptances_no_truncate`, `legal_acceptances_subject_exists`, each with `tgenabled = 'O'` — origin-only, the default state invariant 9 requires (no `DISABLED`, `ENABLE REPLICA` or `ENABLE ALWAYS`) — and with the TRUNCATE guard recorded as statement-level while the other three are row-level. A migration that silently loses one of the four, or that sets `tgenabled` otherwise, fails this test.

**Migration-stage gate, conditional on §13.0 clearing:** if and only if the ledger reconciliation is separately authorised, completed and verified, the migration step also re-runs both `prisma migrate diff` directions and asserts the only pending difference is `legal_acceptances` plus its types, triggers and indexes — **with all four of §7's triggers present in the diff** (a folder that forgets `legal_acceptances_no_truncate` is the exact "silently fewer guards" failure the catalog test above cannot catch before the migration is authored), and **no `ENABLE ALWAYS`, `ENABLE REPLICA` or `DISABLE TRIGGER` statement anywhere in the file** (invariant 9). Until then this suite is written and run against a scratch database created from `schema.prisma`, never against the shared development database.

**Server-action tests** reuse the mocking style of `courier-onboarding-actions.test.ts` (missing tick → field error; incomplete step → tick preserved) and add: a form carrying hostile `role`/`version`/`userId`/**`subjectReference`** fields still records the server-derived values; and no acceptance row is written when the document is not `PUBLISHED`.

**Presentation tests (§8.5):** a unit test that `fingerprintLabel()` equals `documentFingerprint.slice(0, 12)` for every registry entry — so the on-screen label and the stored digest cannot diverge — plus a guard that renders the document page for a `PUBLISHED` fixture and asserts the status strip says published, the draft notices are absent, and the acceptance control names the same title and version as the page. `legal-content-guardrails.test.ts` already forbids wording that implies a recorded acceptance while none exists; that assertion must be extended to `legal.fingerprintNote` when the gate opens (R17).

**E2E / responsive**: acceptance controls render unchecked, block submit, and links resolve on every portrait+landscape project. `legal-responsive.spec.ts` is already ~840-896 tests; **run with `--workers=3`** (8 workers were previously OOM-killed) and as a background job after a rebuild, capturing screenshots first.

**Gates to re-run after Step 2:** `npm run typecheck`, `npm run test`, `npm run lint`, `npm run build` — and `npm run format:check` scoped to touched files (the repo baseline is 21 flagged files; it must return to 21).

---

## 13. Migration plan and rollback

### 13.0 HARD BLOCKER — migration history must be reconciled before any migration work

**Nothing in §13.1-§13.5 may be executed until the discrepancy recorded in §13.2 is reconciled and independently verified.** This is a gate on the *migration stage* specifically, and this document deliberately does not resolve it: rev 1.1 connected to no database and executed no database command.

Why each of the three ordinary routes is unsafe against the current state:

| Route | Why it is blocked |
|---|---|
| `prisma migrate deploy` | Prisma decides what to apply by comparing **recorded names against folder names**, not objects (§13.2, last bullet). On a ledger that already contains a row with no folder and a folder whose own header misreports its state, that comparison is the only check available — and it is demonstrably unreliable here. The deploy would write a new folder onto a baseline nobody can describe. Because `vercel-build` runs `migrate deploy`, merging such a branch *is* an unattended production apply. |
| `prisma db push` | Pushes schema state with **no migration record at all**. It would manufacture a second instance of exactly the defect found in §13.2 (an applied change with no folder), leave `legal_acceptances` invisible to `migrate`, and make every later `deploy` decision against this database less predictable, not more. |
| Authoring a new migration folder now | It cannot be validated. With one recorded-but-absent object (`20261129000000_add_category_cover_image`) and one "REVIEW ONLY / has NOT been executed" migration whose three triggers are verifiably live, there is no way to prove the new SQL neither collides with a hand-applied object nor silently depends on state the ledger claims never happened. |

**Required procedure before this proposal reaches Step 3 — a separate, explicitly authorised task, read-only first.** It is *not* part of Step 1, Step 1.1 or Step 2, and it must not be folded into them:

1. **Capture both diff directions** (§13.2 commands) to files, plus an object-by-object inventory of the live schema — tables, columns, indexes, constraints, triggers, types and enum labels — against the union of every migration's DDL.
2. **Explain the delta, item by item:** each of the 28 ledger rows against the 24 folders, and each unmatched object in both directions. "Unexplained" is a finding, not a pass.
3. **Establish a verified restore point first** — backup / PITR — before any write of any kind, per `docs/delivery/IMPLEMENTATION_PREPARATION.md` (the rule the M2 migration header itself cites).
4. **Then decide, in writing:** re-baseline the ledger (`migrate resolve` / mark applied), author repair migrations, or rebuild a scratch database from `schema.prisma` and treat the live one as the outlier. The choice belongs to the owner after seeing the inventory; this document does not pre-pick it.
5. **Verify independently:** someone other than whoever performed the repair re-runs both diffs and confirms folders, ledger and live schema agree.

Constraints on that task, stated so it cannot drift: no `migrate resolve`, no `db push`, no folder creation or editing, no `_prisma_migrations` write and no DDL without a separate explicit approval for each; and the legal-acceptance schema stays blocked until the reconciliation report exists.

**What the blocker does *not* stop.** Design approval, the `src/server/legal/*` code, the UI plan, and unit/integration tests run against a **scratch or CI database created from `schema.prisma`** — the pattern `checkout.test.ts` already uses via `TEST_DATABASE_URL`. The gate is specifically "apply anything to the shared development or production database", not "write code".

### 13.1 Where the SQL lives first

`vercel-build` is `prisma generate && prisma migrate deploy && next build` (`package.json`), so **anything placed in `prisma/migrations/` is applied to production on the next build**, and locally `resolveMigrationDatabaseUrl` points a non-deployed run straight at the live Supabase database. Until §13.0 clears *and* the owner approves Step 3, prepared SQL belongs in `.local/tmp/` with a "PREPARED — NOT APPLIED" header, exactly as the earlier draft did — **not** in `docs/legal/`, which is where reviewed documents live. Rev 1.1 created no SQL file of any kind.

### 13.2 The migration-history discrepancy (the findings, recorded exactly as found)

The commands that produced these results, to be re-run by the reconciliation task:

```bash
npx prisma migrate status
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
npx prisma migrate diff --from-schema-datamodel prisma/schema.prisma --to-url "$DATABASE_URL" --script
```

```sql
SELECT migration_name, finished_at, rolled_back_at, applied_steps_count
FROM _prisma_migrations ORDER BY started_at;
```

Observed in rev 1 and unchanged by rev 1.1 (**no re-query was run — this remains open**):

- **24** folders in `prisma/migrations/` (plus `migration_lock.toml`) against **28** rows in `_prisma_migrations`.
- **3 rows have `rolled_back_at` set** — two later succeeded under the same name, one (`20261101145525_catalog_and_inventory`) was superseded by a renamed folder.
- `20261129000000_add_category_cover_image` is recorded **applied**, has **no local folder**, and `categories` has **no cover column** — an applied record the schema does not show.
- `20261202000001_delivery_m2_constraints` is recorded applied and its **three triggers are live**, even though its own header still reads "REVIEW ONLY. This migration has NOT been executed" — a migration reported not executed whose effects are present.
- `npx prisma migrate status` nonetheless reported 24 migrations and **"Database schema is up to date!"**, because Prisma compares recorded names, not objects.

Consequence: **do not trust headers or status alone.** The two `migrate diff` runs above are what prove the new table is genuinely absent, and they are also the only check that catches a hand-applied object arriving twice. These four findings are the basis of §13.0; they are recorded here as findings, not as a repaired state.

### 13.3 Proposed sequence

0. **Clear §13.0.** Until the reconciliation report exists and is independently verified, stop here; steps 1-2 do not run.
1. **Migration `20261211000000_legal_acceptance_records`** — one folder, additive only, hand-authored in house style (snake_case `legal_acceptances`, `CREATE UNIQUE INDEX "legal_acceptances_subject_role_document_version_key"`, named `CHECK` constraints, matching how `carts_owner_check` and the `*_key` uniques are written here). **No `CONSTRAINT "legal_acceptances_user_id_fkey"` line: rev 1.2 removes the foreign key, and with it the `ON DELETE SET NULL` / `ON UPDATE CASCADE` pair §6.7 rejects** (§17):
   - `CREATE TYPE` for the three enums;
   - `CREATE TABLE "legal_acceptances"` with `"id" UUID NOT NULL` (app-generated, like every other model here) and `"subject_reference" UUID NOT NULL` as its only identity column — no `"user_id"` column at all;
   - `CHECK (char_length("document_fingerprint") = 64 AND "document_fingerprint" ~ '^[0-9a-f]+$')` — the format rule the repository already relies on informally for `token_hash`;
   - `CHECK ("document_version" <> '')`, `CHECK ("locale" ~ '^[a-z]{2}(-[A-Z]{2})?$')`;
   - the subject-keyed unique index plus `legal_acceptances_document_code_document_version_accepted_at_idx` — and no `(user_id, accepted_at)` index;
   - **four** triggers from §7: the unconditional row-level `legal_acceptances_no_update` and `legal_acceptances_no_delete`, the **statement-level** `legal_acceptances_no_truncate` added in rev 1.3 (facts T1/T2 — without it a `TRUNCATE` walks past the whole guard set), and the insert-time `legal_acceptances_subject_exists`, whose function now takes a `FOR KEY SHARE` lock on the subject row rather than a snapshot read (§6.8.2). All four stay in the default, simply-enabled state: no `ENABLE ALWAYS`, no `ENABLE REPLICA`, no `DISABLE TRIGGER` anywhere in the file (invariant 9, §6.8.3).
2. **`prisma/schema.prisma`** — add the model and the three enums, and the two `AuditAction` labels (`LEGAL_DOCUMENT_ACCEPTED`, `LEGAL_DOCUMENT_ACCEPTANCE_DECLINED`), following the existing "labels added by migration" comment style. **`User` is not edited** (rev 1.1's `legalAcceptances` relation line is gone, §4.3).
3. **`npx prisma generate`** (already covered by `prebuild`/`postinstall`), then typecheck/tests.
4. **Code** (`src/server/legal/*`) — Step 2, gated by §8.3 so nothing writes yet.
5. **UI** — Step 3, after counsel completes §XIII and `status` becomes `PUBLISHED`, and including the status-aware view change in §8.5.

Order matters: the table must exist before the code that writes to it, and the code must exist before the UI that can tick a box. Each migration folder is applied once and never edited afterwards (README:441).

### 13.4 Known Postgres pitfalls for this shape

- **Adding an enum label later cannot be used in the same transaction.** Prisma wraps each migration file in one transaction; `ALTER TYPE … ADD VALUE` is legal in a transaction on modern Postgres but the new label cannot be *consumed* by an `INSERT` in that same transaction. So `COOKIE_POLICY` — a draft held for review and deliberately without a body — is **excluded** from the initial enum, and its later addition must be its own migration with no data back-fill inside it.
- A running `next dev` keeps Postgres enum values cached per pooled connection, so an enum-adding migration against a live dev server "looks like a bad password until the dev server restarts" (README:443-446).
- Enum labels are irreversible in place: removing a label means dropping and rebuilding the type. Creating all three types in the same migration as the table means `DROP TABLE` + `DROP TYPE` reverses the whole thing in one step.
- **A TRUNCATE trigger cannot be row-level.** *"...triggers that are specified to fire for `TRUNCATE`, though only `FOR EACH STATEMENT`"* (fact T2), so an author who writes `FOR EACH ROW` gets an error at deploy time — the fix is the clause, never the removal of the trigger. All four guards live in the same migration as the table, and since same-kind triggers fire *"in alphabetical order by name"* while these are three distinct events, ordering is immaterial here (§12 case 12 is what proves all four actually exist).
- **The subject guard needs a privilege, not just a read.** A locking clause *"requires `UPDATE` privilege as well (for at least one column of each table so selected)"* (fact C7). The application role holds it today because it owns the tables (§7); if a later hardening pass introduces a least-privilege role, that role must keep `UPDATE` on one `users` column or every acceptance insert fails — the guard fails **closed**, which is the safe direction but must not be discovered in production.
- **The guard holds a `users` row lock until its transaction ends.** That is the point of it (§6.8.2), and the constraint it puts on Step 2: no external call — email, payment, push — may sit inside a transaction that writes acceptances, because it would keep that account undeletable and its **`email` uneditable** (§6.8.4) for the duration of the network wait. Write, commit, then notify; the same rule already applies to `recordAuditEvent`, which takes the transaction client for exactly this reason.

### 13.5 Rollback

```sql
DROP TRIGGER  "legal_acceptances_no_update" ON "legal_acceptances";
DROP TRIGGER  "legal_acceptances_no_delete" ON "legal_acceptances";
DROP TRIGGER  "legal_acceptances_no_truncate" ON "legal_acceptances";  -- rev 1.3
DROP TRIGGER  "legal_acceptances_subject_exists" ON "legal_acceptances";
DROP FUNCTION "legal_acceptances_require_subject"();
DROP FUNCTION "legal_acceptances_reject_mutation"();
DROP TABLE    "legal_acceptances";
DROP TYPE     "LegalAcceptanceSource", "LegalDocumentCode", "LegalActorRole";
```

Safe at every stage of this plan **before rows exist**: the table has no dependents in either direction (rev 1.2 removed its only foreign key, §6.7) and `DROP TABLE` takes its triggers with it; after Step 2 the only dependent is server code that stops compiling once the schema changes (the generated client rebuilds from it). The `DROP TRIGGER` lines are listed only for a **partial** revert — dropping the guard while keeping the table — and they are ordered so the mutation guards go before the function they share: `DROP FUNCTION "legal_acceptances_reject_mutation"()` is refused while any of the three triggers still depend on it, so whoever reverts by hand must do it in this sequence, not in the order that reads best. Note what rev 1.3 makes explicit: **this list is the only way to empty the table by SQL**, because the four guards otherwise reject `UPDATE`, `DELETE` and `TRUNCATE` alike — which is the §6.5 item 7 erasure procedure's first step, and it must be executed by a role that owns the table, logged, and reviewed as the deliberate act it is. Once acceptance rows exist the table is legal evidence, so **any rollback that removes rows is the retention decision reserved in §6.5 — it needs the owner's and counsel's sign-off, and it requires the trigger exception in §7 to be deliberately dropped and restored. It is not a routine revert.**

---

## 14. Risks and unresolved decisions (each needs an owner answer)

| # | Decision | Recommendation |
|---|---|---|
| R1 | All eight documents are `DRAFT_UNPUBLISHED`; nothing can record acceptance today. | Accept it as the design's safety property (§8.3). Build, test with fixtures, ship inert; flip `status` only in a reviewed commit after the §XIII record is complete. |
| R2 | Buyer registration has no terms control, and 5 UI locales × new keys must stay in parity. | Add separate controls (never overload `consent`); keys into all five dictionaries; copy counsel-approved, not invented. |
| R3 | Should buyer acceptance **block** account creation, or be recorded but non-blocking for buyers while blocking sellers and agents? | Recommend blocking for seller/agent flows (contract agreements) and, for buyers, blocking at the first order rather than at sign-up, so a marketplace visitor is not silently lost — an owner/commercial call, not a technical one. |
| R4 | Store IP address / user agent as technical evidence? | **Omit in v1** (§3.7: no precedent, the Privacy Policy that would disclose it is unpublished, and the repo explicitly distrusts UA strings). If counsel requires it, add nullable `ip_address INET` in a later additive migration plus a retention rule. |
| R5 | `ADMIN` and `DELIVERY_COMPANY` have no legal capacity in the pack. | Keep them unmapped and throwing. If delivery companies must sign, that is a new document and a new enum label — not a re-use of the courier one. |
| R6 | ~~Admin hard-delete fails for any user with acceptances~~ **resolved as a design choice in rev 1.1, closed technically in rev 1.2; the policy half is still open.** | Technical half adopted: **no foreign key at all**, with a permanent `subject_reference` as the sole identity column, so deletion neither blocks nor rewrites anything in the evidence table (§6.3, §6.7). Rev 1.1's nullable `SET NULL` link is removed because Postgres performs that update as an ordinary `UPDATE` no trigger can distinguish from tampering. Still open: the retention/erasure approvals in §6.5, and whether the dead `account-has-records` branch is made real or removed. |
| R7 | Fingerprint covers the **English body only**; translated bodies will need per-locale fingerprints and a re-acceptance policy. | Define "is a translation a new version?" before translations ship. The `locale` column is already sized for it. |
| R8 | `version` is a hard-coded `"1.0"` with no bump mechanism; nothing proves the text behind a stored label. | Adopt the `FINGERPRINT_HISTORY` guard test (§5) and a written bump rule; keep the label format free-form (`VARCHAR(32)`) so `"1.0"` → `"1.1"` → `"2027-03"` stays possible. |
| R9 | **HARD BLOCKER:** the migration ledger does not describe the live database (§13.2) — 24 folders vs 28 rows, one applied row with no folder, one folder recorded applied whose own header says it never ran while its triggers are live. | **Unresolved, and intentionally so.** No `migrate deploy`, no `db push`, no new migration until the separate read-only reconciliation in §13.0 is authorised, performed, decided in writing, and independently verified. Design and code work may proceed against a scratch database. |
| R10 | Declines: audit-only, or a first-class refusal record? | Audit-only for v1 (§10 row 8) — a refusal is not an agreement and must never share a table with one. |
| R11 | Where to enforce re-acceptance of a new version (layout gate, action-level check, or both). | Action-level checks plus a non-blocking notice on the account settings legal section; enforce in middleware only if the owner wants a hard wall, and re-verify against `cacheComponents`/PPR reads first. |
| R12 | A courier whose `vendorId` changes (independent → seller-managed, or hired by a company). | Require a fresh acceptance for the new capacity, written in the same transaction as the change; until that hook exists, do not treat agent documents as covering both models. |
| R13 | **Retention and erasure policy — the owner's and counsel's decision, not this document's.** How long acceptance evidence survives a deleted account, whether an erasure request overrides that, and whether `subject_reference` itself may be retained (§6.5 items 1-4, 7). | The schema is built to support **either** answer without a later redesign: evidence outlives the account outright — rev 1.2 removed even the link that could be dropped — and no automatic purge exists. What it must not get is an implied policy. Needs counsel before Step 3 opens the gate. |
| R14 | Social/OTP accounts are created inside the Auth.js callback with no form, so they can never accept anything. | Add a first-login acceptance step (`source: ACCOUNT_SETTINGS`) rather than writing evidence from a callback. |
| R15 | Tamper-*evidence* beyond the application tier. | Decide whether the legal argument needs an external anchor (signed daily digest / replicated table / backup to a separate account). Not built here. Rev 1.3 upgrades this from a caveat to a table: §6.8.3 states, per mechanism, that the four triggers stop every ordinary SQL path — **including the table owner's**, since no role is exempt from a trigger — and stop nothing available to a role that can `ALTER TABLE … DISABLE TRIGGER`, `DROP TRIGGER`, `DROP TABLE`, or set `session_replication_role = replica` (a setting reserved to *"superusers and users with the appropriate `SET` privilege"*, and one that *"also disables all foreign key checks"*, so no keyed design does better). Rev 1.3 closes the `TRUNCATE` hole that rev 1.2 left; it does not narrow the privileged-actor half at all. **Wording rule, applies to Step 2 onward: nothing in this project may describe this storage as tamper-proof, tamper-evident, admin-immune or WORM.** |
| R16 | `ACCEPTANCE_AND_VERSIONING_RECORDS` (§IX) is listed as an undrafted document whose blocker is this very mechanism. | When the backend ships and counsel approves, that registry entry becomes draftable, and the ToS sentence at :73 must be rewritten in the same change. |
| R17 | `LegalDocumentView` hard-codes the draft status and renders the draft notices unconditionally (`legal-document.tsx:60-62,85-93`), and `legal.fingerprintNote` states in the interface that no acceptance record exists. Both become false the day a document is `PUBLISHED`. | Make the status strip, the notices and that sentence status-driven **in the same reviewed change** that opens the gate, with owner/counsel-approved wording in all five dictionaries (§8.5). Until then the gate stays closed, which is why this is a Step 3 dependency rather than a blocker here. |
| R18 | Evidence for a removed account is readable only by `subject_reference`, and re-identifying it is possible today through `audit_logs.target_id` and any backup/PITR restore (§6.1, §6.5 items 5-6). | Decide **who** may query unlinked evidence and **whether** re-identification is permitted at all, before any admin screen surfaces acceptance history. A reporting surface is a Step 3 build; the policy is not decided here. |
| R19 | Rev 1.2's trade-offs, stated so they are not discovered later: (a) no foreign key means the database does not *continuously* prove `subject_reference` names a live account — only the insert-time check in §7 does; (b) the unconditional trigger of §7 becomes a hazard the day anyone adds a foreign key to or from this table, because Postgres' own referential action would be blocked by it and the parent statement would abort (§37.1); (c) there is no Prisma relation, so `include`/`join`-style reads of acceptances through `User` are unavailable by design. | Keep the §12 schema-text guard (invariant 1) as CI, and state the "no edges on this table, ever" rule in the migration header so a future contributor does not re-add the link this review removed. If the owner later requires continuous account-existence proof, that is a re-open of §6.7 Option C — a second table, not an FK on this one. **Rev 1.3 sharpens (a) and reverses the sign on (b):** the insert-time check is now a *locking* one, so what it proves is that the account existed at the commit instant and could not be deleted across it (§6.8.2) — still not continuous, and deliberately so, since a subject may be deleted a millisecond later under whatever §6.5 retention rule the owner picks. And (b) has a second edge now that it is checked: with no incoming key, no `TRUNCATE … CASCADE` can reach this table either, whereas rev 1.1's edge would have let one statement wipe the evidence (§6.8.1 fact T4). The no-foreign-key choice is therefore stronger against bulk loss as well as against tampering. |
| R20 | **New in rev 1.3, scoped precisely in rev 1.4 — the operational consequences of the locking guard and the TRUNCATE trap.** (a) The `AFTER INSERT` guard holds a `FOR KEY SHARE` lock on the subject's `users` row until its transaction ends, and rev 1.4 establishes the collision set exactly: a concurrent `DELETE` of that row **and** a concurrent `UPDATE` of `users.id` or `users.email` wait behind it (§6.8.4); every other column write on the row does not. On today's code that is one admin action (`admin/actions.ts:201-208`), so the practical cost is a short row-level wait, not throughput. (b) under a non-Read-Committed default the guard surfaces as `40001` *"could not serialize access due to concurrent update"* rather than as a wait; (c) the guard needs `UPDATE` privilege on at least one `users` column, so a future least-privilege role can break acceptance silently-at-first-glance (it actually fails loudly, every insert); (d) the no-cycle finding in §6.8.2 answer 4 is an observation about the two code paths as they exist today, not a theorem about future ones; (e) the key-column set is defined by *eligible* unique indexes, and the manual adds *"but this may change in the future"*, so a future PostgreSQL release can widen what the guard blocks — the design never relies on a write being non-conflicting (§6.8.4). | **No owner decision is required to accept the design** — these are implementation duties, listed so Step 2 cannot miss them: implement §8.4's four-way outcome handling (P2002 / `legal_acceptances_unknown_subject` / `legal_acceptances_immutable` / `40001`), never place an external call inside a transaction that writes acceptances (§13.4), run the §15.4 isolation-level and privilege confirmation plus §15.5's V5 against a scratch database before the gate opens, keep the §12 case 7 pair (non-key write does not wait, `email` write does) as a regression test for (e), and treat any proposed **bulk back-fill** of acceptances (e.g. "record agreement for all existing users") as a separate design task needing a lock plan, because it serialises on every touched account. |

---

## 15. Read-only confirmation

### 15.1 Rev 1 (the original architecture review)

| Restriction (brief §7) | Status |
|---|---|
| Run Prisma migrations / `migrate deploy` | **Not done** |
| Run `prisma db push` / `db seed` / reset | **Not done** |
| `prisma validate` | Run — read-only, no connection, schema still valid |
| `prisma migrate status` | Run — read-only; reported 24 migrations, up to date |
| SQL executed against the live database | **`SELECT` only**, explicitly read-only: `information_schema.tables/columns`, `pg_type`/`pg_enum`, `pg_trigger`, `_prisma_migrations`, `count(*)` on `users` (§1). No `INSERT`/`UPDATE`/`DELETE`/DDL of any kind. |
| Modify `prisma/schema.prisma` | **Not done** |
| Modify authentication, registration or onboarding code | **Not done** |
| Modify API routes, services or components | **Not done** |
| Change any legal document | **Not done** |
| Touch `.env`, credentials or production config | **Not done** |
| Delete, reset, stash or overwrite existing changes | **Not done** — `git status --porcelain` = 67 paths, unchanged; `HEAD` = `7a999e5`, branch `main` |
| Commit / push / merge / deploy | **Not done** |
| Files created or modified in this step | **`docs/legal/PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md`** only (plus the empty `docs/legal/` directory it lives in) |

### 15.2 Rev 1.1 (this correction pass)

| Restriction (Step 1.1 brief §5) | Status |
|---|---|
| Modify `prisma/schema.prisma` | **Not done** — `git status --porcelain -- prisma/schema.prisma` empty |
| Create or modify migration folders / SQL files | **Not done** — `prisma/migrations` clean; no `.sql` path added or changed anywhere in the working tree |
| Execute Prisma migration commands (`migrate deploy/dev/reset/status`) | **Not done** — none run in this revision |
| Execute `prisma db push` | **Not done** |
| **Connect to or query the live database** | **Not done** — no `psql`, no Prisma CLI connection, no script. The §1 and §13.2 database results are rev 1's, reproduced without re-execution, and §13.0 states they remain unverified-and-unrepaired. |
| Execute DDL or DML | **Not done** |
| Modify authentication, registration, legal-acceptance services, routes, APIs or UI | **Not done** — the deletion, registry, view and consent files were **read** to verify §6.1 and §8.5; none edited |
| Modify `.env` | **Not done** |
| Delete / reset / stash / overwrite / discard existing changes | **Not done** — 45 tracked modifications and 23 untracked paths preserved |
| Commit / push / merge / deploy | **Not done** — `HEAD` still `7a999e5`, branch `main` |
| Start Phase 2 Step 2 | **Not started** |
| Files modified in this revision | **`docs/legal/PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md`** only — the same single file rev 1 created; it is still untracked (`?? docs/legal/`), so the tree went from 67 paths to 68 in rev 1 and stayed at 68 through rev 1.1 |

### 15.3 Rev 1.2 (this final database-integrity review)

| Restriction (Step 1.2 brief) | Status |
|---|---|
| Do not modify application code | **Not done** — no file under `src/`, `scripts/` or `tests/` was written; `src/features/admin/actions.ts` and the legal layer were read, not edited |
| Do not modify `prisma/schema.prisma` | **Not done** — `git status --porcelain -- prisma/schema.prisma` empty; the schema is read in §4.3 and §6.7 only as a design target |
| Do not create or modify SQL files | **Not done** — no `.sql` path exists or changed in the working tree; §7's SQL lives inside this document |
| Do not create migrations | **Not done** — `prisma/migrations` clean; §13.3 describes a folder that has not been authored |
| **Do not connect to or query the database** | **Not done.** §6.7's PostgreSQL behaviour comes entirely from the official manual (four pages, named in §1) plus the repository's own `schema.prisma`; no `psql`, no Prisma CLI, no Node script, no connection of any kind. The deployment's server version is therefore deliberately **not** asserted in this document |
| Do not run `db push`, migrate commands, or any DDL/DML | **Not done** — no Prisma CLI command was run in this revision |
| Do not modify any other repository file | **Not done** — one path written, listed below |
| Do not commit, push, merge or deploy | **Not done** — `HEAD` still `7a999e5`, branch `main`, 68 porcelain paths preserved |
| Do not treat this review as approval to implement | **Not treated as such.** §6.7 is a recommendation awaiting the owner's decision, and §13.0 still blocks the migration stage |
| Files modified in this revision | **`docs/legal/PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md`** only |
| Start Phase 2 Step 2 | **Not started** |

### 15.4 Rev 1.3 (the final PostgreSQL technical review)

| Restriction (Step 1.3 brief §5) | Status |
|---|---|
| Edit only the existing proposal file | **Done — and only that.** One path written: `docs/legal/PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md`. It is still untracked (`?? docs/legal/`), so the porcelain count stays **68** (67 pre-existing dirty paths + this file) |
| Modify `prisma/schema.prisma` | **Not done** — `git status --porcelain -- prisma/schema.prisma` empty; the `User` model was read at `schema.prisma:228-271` for §6.8.2 fact C3 only |
| Create or modify migration or SQL files | **Not done** — `git status --porcelain -- prisma/migrations` empty; no `.sql` path exists in the tree; §7's SQL lives inside this document, and §13.1 still says prepared SQL belongs in `.local/tmp/` with a "PREPARED — NOT APPLIED" header |
| Modify application code, APIs, authentication, registration or admin functionality | **Not done** — `src/features/admin/actions.ts` and `src/features/checkout/service.ts` were **read** for §1's ordering and locking evidence; neither edited, and no deletion-path change is proposed (§6.8.2 works entirely inside the trigger) |
| Modify legal documents or Legal Center UI | **Not done** — no file under `src/content/legal/`, `src/components/legal/`, `src/app/(storefront)/legal/` or any dictionary was touched |
| **Connect to or query the live database** | **Not done.** No `psql`, no Prisma CLI, no Node script, no connection string read. Every PostgreSQL statement in §6.8 and §7 is quoted from the ten manual pages named in §1. **No test in §12 was executed in this step** — they are the specification Step 2 must satisfy, and none is reported as passing |
| Execute DDL or DML, run migrations, `db push`, seed or reset commands | **Not done** — nothing was run against any database |
| Modify `.env`, credentials or configuration | **Not done** |
| Commit, push, merge or deploy | **Not done** — `HEAD` still `7a999e5`, branch `main` |
| Delete, reset, stash or overwrite existing user work | **Not done** — all 67 pre-existing dirty paths preserved untouched; no `git stash`, `reset`, `checkout` or clean command was run in this step |
| Attempt to fix the migration-history discrepancy | **Not attempted.** §13.0 and §13.2 are byte-for-byte untouched; the HARD BLOCKER is unresolved and §13.3 step 0 still stops the sequence there |
| Resolve a business, legal or policy decision | **None resolved.** §6.5's seven owner items, §6.7's Option B approval, and §14's open rows stay open; §6.8's changes are technical corrections, and R20 is explicitly labelled as needing no owner decision |
| Start Phase 2 Step 2 | **Not started** — this revision ends at the document |

**Open verification items created by rev 1.3** (to be run against a scratch/CI database, never the live one, and none of them answerable from documentation):

| # | Item | Why it is open |
|---|---|---|
| V1 | `SHOW default_transaction_isolation` and `SHOW lock_timeout` on the deployment | §6.8.2's serialisation argument is written for Read Committed, the documented default, and the repository sets no level (§1). Whether the Supabase side changes either is a server fact this step could not inspect |
| V2 | Confirm the application role is the owner of `users` and `legal_acceptances`, and holds `UPDATE` on at least one `users` column | fact C7 makes the guard privilege-dependent; rev 1.2's owner finding came from rev 1's live queries and has not been re-run |
| V3 | Run §12 cases 4 and 7 (the TRUNCATE rejection and the two-connection concurrency schedules) against a scratch database the moment §13.0 clears or against a locally-created schema DB | These are behavioural claims about Postgres, and this document refuses to report an unexecuted test as passed |
| V4 | Verify no operational tooling truncates or reloads this table (`pg_dump`/`pg_restore` ordering, any subscription, any CI reset path) | §7 relies on `pg_dump` restoring data before triggers for the insert guard, and §6.8.3 keeps the guards out of `ENABLE ALWAYS` so a replica-role load is not aborted — both need one confirmation against the real restore procedure |

V1-V4 remain open and unanswered after rev 1.4; nothing in rev 1.4 executed, observed or measured anything.

### 15.5 Rev 1.4 (this row-locking correction)

Rev 1.4 is narrower than rev 1.3 by design: one claim about which `users` updates collide with the subject guard's `FOR KEY SHARE` lock was re-checked against the repository's own DDL and against *Explicit Locking* §13.3.2, found wrong, and corrected everywhere it appears (§0, §1, §6.7 invariant 10, §6.8.2 fact C3 and answer 2 and its closing paragraph, §6.8.4, §7's SQL comment, §8.4, §12 case 7, §13.4, R20, §16, §17). **No database was connected to, no command was executed, no file other than this proposal was written, and no §12 test was run.**

| Restriction (Rev 1.4 brief §4) | Status |
|---|---|
| Edit only the existing proposal file | **Done — and only that path.** `docs/legal/PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md` remains untracked (`?? docs/legal/`), so the porcelain count is unchanged at **68** |
| Modify `prisma/schema.prisma` | **Not done.** The `User` model was **read** at `schema.prisma:228-271` to inventory its unique constraints (§6.8.4); no line changed |
| Create or modify migration or executable SQL files | **Not done.** `prisma/migrations/20261101102412_init/migration.sql` was **read** for its index DDL (`:38`, `:41`), and every migration was grepped for index/constraint definitions `ON "users"(` and for `REFERENCES "users"("email")`; no file under `prisma/migrations` changed and no `.sql` artifact was created or edited in this pass |
| Connect to or inspect the live database; run SQL against any database | **Not done — categorically.** No `psql`, no Prisma CLI, no Node script, no connection string read, no scratch-database experiment. The `pg_locks` behaviour rev 1.4 discusses is **reasoned, not observed**, which is why it is recorded as V5 below rather than as a confirmed fact |
| Modify authentication, registration, authorization or legal-acceptance implementation | **Not done.** `src/features/admin/actions.ts:186-225` and the other `user.update` call sites in `src/` were **read** as contention evidence; nothing edited, and the account-deletion path is still untouched (§6.5, §6.8.2) |
| Run migrations, `db push`, seed or reset commands | **Not done** |
| Modify `.env`, credentials or configuration | **Not done** |
| Commit, push, merge, rebase, switch branches, deploy | **Not done** — `HEAD` still `7a999e5`, branch `main`, nothing staged |
| Delete, reset, stash, overwrite or discard existing user changes; clean the working tree | **Not done** — all 67 pre-existing dirty paths preserved; no `git stash`/`reset`/`checkout`/`clean` command run |
| Change the schema design | **No design decision changed.** No column, enum, index, trigger, relation, gate, retention reservation or business rule was altered; `FOR KEY SHARE` is kept, because the correction moves it in the *stricter* direction (§6.8.4). No integrity invariant was removed or weakened |
| Attempt the migration-history reconciliation | **Not attempted.** §13.0 and §13.2 are byte-for-byte untouched; the HARD BLOCKER is unresolved |
| Report database behaviour or a test as verified | **Not claimed anywhere in this revision.** §6.8.4 states its own evidence class (manual wording + repository DDL) and points at V5 for what remains unproven |
| Start Phase 2 Step 2 | **Not started** — this revision ends at the document and waits for approval |

**Open verification item created by rev 1.4** (to be run against a scratch/CI database, never the live one):

| # | Item | Why it is open |
|---|---|---|
| V5 | Observe the `email`-versus-key-share collision directly: two connections, A inserting an acceptance so the guard holds its `FOR KEY SHARE` lock, B issuing `UPDATE "users" SET "email" = …`, with `pg_locks` and `pg_stat_activity` read between them. Same pass, one added read: the mode that an `audit_logs` insert takes on `audit_logs.actor_id`'s parent row (`schema.prisma:795`), which §6.8.4 deliberately does not assert | rev 1.4's conclusion rests on §13.3.2's wording ("unique index … that can be used in a foreign key") plus this repository's own DDL, not on an observation; the implementing C function was not located in the `master` sources checked in §1, so no code-level confirmation exists. §12's case 7 is written so this fails loudly whichever way the behaviour turns out, and R20(e) records that the manual itself says the column set "may change in the future" |

---

## 16. Does the current architecture support this design?

**Yes at the application and schema-design level. No at the deployment level today — one hard blocker stands in front of the migration stage.**

Supporting:

- The registry already publishes `code`, `version`, `status`, `appliesTo` and a server-computed `fingerprint` for every document — the design consumes them instead of duplicating them, which is what makes the §8.5 presentation workflow expressible without new authorities.
- The fingerprint is provably server-side (`server-only` + `node:crypto`), which is what makes "never trust a client hash" achievable structurally.
- Append-only evidence is an established pattern here (`CommissionRule`/`CommissionLedger`, `AuditLog`), and DB guardrail triggers are already running in production — including the column-list `UPDATE OF` form this design **no longer needs** and the simpler unconditional `BEFORE UPDATE`/`BEFORE DELETE` pair §7 now uses — so the immutability layer asks for nothing the deployment cannot express. Rev 1.3's fourth trigger is the same mechanism at statement level: PostgreSQL supports `BEFORE TRUNCATE` guards natively, so nothing external is required.
- **Row locking is already part of this codebase's vocabulary.** `src/features/checkout/service.ts:126-135` opens a Prisma interactive transaction with a raw `SELECT … FOR UPDATE` specifically to stop two concurrent submissions consuming the same lines. Rev 1.3's guard uses the same idea one level down — inside the trigger, where no code path can forget it — and needs weaker locking than that precedent, which is a good sign for the deployment but is *not* the evidence: §6.8.2's facts C1-C5 come from the manual.
- **Account deletion does not conflict with the evidence requirement, and no longer even interacts with it.** Rev 1's `Restrict` did conflict; rev 1.1's `SET NULL` avoided the conflict but left a writable identity column that the database cannot protect (§6.7). Rev 1.2 resolves it the other way round: **no referential action of any kind** (`Cascade`, `Restrict`, `SetNull`, `SetDefault`, `NoAction`) is declared on this table, so the admin hard-delete neither fails nor rewrites evidence, and the trigger needs no exception — which is what turns "immutable except one column" into "immutable".
- Nothing about the acceptance record depends on the account still existing: §4.3's unique key, §8.5's evidence workflow and §9's reads all run on `subject_reference`, so the removed FK was load-bearing for no requirement.
- Every write path this feature needs is already transaction-wrapped and actor-scoped (`getSessionActor`, the guards, `recordAuditEvent(client, …)`).

Blocked:

- **§13.0 — the migration-history discrepancy.** The ledger, the folders and the live schema do not agree, so no `migrate deploy`, no `db push` and no new migration folder is safe against this database. Reconciliation is a separate, explicitly authorised, read-only-first task, and it is **still unresolved** after rev 1.1, rev 1.2 and rev 1.3, none of which connected to or queried anything. Everything in §13.1-§13.5 is written for the day it clears; none of it may run before then. Rev 1.2 changed the *shape* of the migration §13.3 will eventually author — one table, no foreign key, triggers; rev 1.3 changes only the trigger count (three → four) and one function body (`FOR KEY SHARE`); rev 1.4 changes **no statement** — only a comment inside §7's SQL block and the prose claim about which concurrent `users` writes that lock blocks (§6.8.4) — and none of the three touched the blocker in front of them.

Open decisions requiring an owner answer (not blockers to approving the design): **§6.5** retention, erasure and whether admin deletion stays available; **§6.7** approval of the no-foreign-key decision itself, including the existence-proof trade-off; **§14 R19** the consequences accepted with it (no continuous account-existence constraint, and the standing rule that nothing may ever reference this table); **§8.6/§3.4-§3.5** the consent-semantics split plus the missing buyer and social controls; **§14 R3** blocking versus recording; **§14 R17** the status-aware document view and the interface sentence that currently denies records exist.

Rev 1.3 adds **no new business, legal or policy decision** — R20 is explicitly a list of implementation duties, and §6.8's two corrections are technical. It does add two things the owner should consciously accept when approving the design: the **ceiling** in §6.8.3 (these guards bind ordinary SQL from any role, including the table owner, and bind nothing that a table-owning or superuser role can switch off — and no wording in this project may claim otherwise), and the **four verification items** in §15.4, which must be executed against a scratch database before the publication gate opens rather than assumed from this document.

Rev 1.4 likewise decides nothing. It narrows one of the technical claims behind §6.8.2 — the guard blocks a concurrent `DELETE` and a concurrent `email` update, and nothing else on the row (§6.8.4) — and adds a fifth verification item, **V5** in §15.5, because that behaviour is reasoned from the manual and this repository's DDL rather than observed. The design, the SQL statements, and every open owner decision are unchanged.

Dependency, unchanged: **§8.3/§14 R1** — counsel must complete the framework §XIII review and set `PUBLISHED` before any acceptance can be recorded at all. That dependency is what keeps the sequence safe even after §13.0 clears: the schema, service and UI can be finished, reviewed and deployed while the platform continues to record nothing.

---

## 17. Revision history

| Rev | Date | Scope | Notes |
|---|---|---|---|
| 1 | 2026-12-11 | Phase 2 Step 1 | Initial architecture review and schema proposal. Two subagent survey reports were discarded in part: one listed `src/lib/*.ts` files and `src/server/audit/define.ts` which do not exist, and the other misplaced `src/i18n/dictionaries/*.json` (actual: `src/i18n/messages/*.json`) and cited a `docs/06` statement that is not in that file. Every claim in this document was re-verified against the files and the live database. |
| 1.1 | 2026-12-11 | Phase 2 Step 1.1 (proposal correction) | Document-only revision; **no database connection and no database command was run in this pass**. Four corrections, per the owner's review: **§6 rewritten** — rev 1's `onDelete: Restrict` conflicted with the live admin hard-delete flow, so the design now splits the permanent `subject_reference` (non-FK, uniqueness key) from a nullable `user_id` FK with `ON DELETE SET NULL`; options A-E evaluated, account soft deletion evaluated and deferred as a business decision, and the retention/erasure questions explicitly reserved for the owner and counsel (§6.5). **§7** — one blanket `BEFORE UPDATE OR DELETE` trigger replaced with a column-list `UPDATE OF` trigger plus an unconditional `DELETE` trigger, because referential `SET NULL` fires a child `UPDATE` trigger and a wider guard would have blocked the deletion flow §6 exists to protect. **§13.0 added** and §13.2 retitled — the migration-history discrepancy is stated as a HARD BLOCKER with the exact rev 1 findings preserved, why `migrate deploy`/`db push`/a new folder are each unsafe, and the separate authorised read-only reconciliation procedure; it remains **unresolved**. **§8.5 added** — the presentation-and-evidence workflow, seven rules mapped to mechanisms, plus the status-aware-view prerequisite and the "no tracking, no new personal data" non-goals. Supporting edits: §0, §1, §4.1, §4.3, §11, §12, §13.1/§13.3/§13.5, §14 R6/R9/R13 + new R17/R18, §15.2, §16. Two rev 1 cross-reference errors fixed (§1 pointed at §12 for the read-only disclosure — it is §15; §6.1 attributed the rejected id-snapshotting alternative to R13, which is retention). |
| 1.2 | 2026-12-11 | Phase 2 Step 1.2 (final database-integrity review) | Document-only revision, same restrictions as rev 1.1: **no database connection, no command, no schema/SQL/migration/application-file change.** The owner's review found that rev 1.1's design "may allow arbitrary direct updates to that column, not only the intended foreign-key `ON DELETE SET NULL` operation" — **the finding is confirmed.** **§6.7 added**: the PostgreSQL behaviour is quoted from §37.1 (a referential action is an *ordinary* `UPDATE` on the referencing table and fires its triggers, and a trigger that blocks one risks breaking referential integrity), §41.10.1 (the complete trigger-variable list contains no cause, so **the FK-generated update cannot be distinguished from a hand-written one — stated explicitly, with no invented trigger workaround**), §5.5.5 (`SET NULL` is documented for optional information; constraints still bind the produced row; `ON UPDATE CASCADE` copies the new value), §5.5.1 (a cross-row `CHECK` is unsupported; a one-time insert check is the documented trigger case), §37.2 (visibility). Options A/B/C from the brief are evaluated against integrity guarantees, deletion behaviour, immutability and operational cost; **Option B is recommended** — remove the nullable `user_id` FK, keep `subject_reference` as the sole identity column, make both guardrail triggers **unconditional**, and recover the existence proof with an `AFTER INSERT` trigger. Result: the writable hole disappears, the `ON UPDATE CASCADE` versus frozen-`subject_reference` contradiction in §13.3 is dissolved, and `User` needs no model edit at all. Supporting edits: §0, §1 (docs consulted), §2, §4.1, §4.3 (model, index and relation line), §6.3-§6.6, §7 (three triggers, two functions, no exceptions, plus the structural condition), §8.1, §8.5, §9, §10, §11 (new tamper row), §12 (schema-text and integration assertions), §13.3/§13.5, §14 R6/R13 + new R19, §15.3, §16. **§13.0, §13.2 and R9 are untouched and the migration-history discrepancy remains an unresolved HARD BLOCKER.** |
| 1.3 | 2026-12-11 | Phase 2 Step 1.3 (final PostgreSQL technical review) | Document-only revision under the same restrictions, plus one narrower scope: **the two issues the owner raised were both confirmed as real defects in rev 1.2's guardrail layer, and both are corrected without reopening any architectural decision.** **§6.8 added** (facts T1-T6, C1-C8, all quoted from ten PostgreSQL 19 `docs/current` pages named in §1): **(A) `TRUNCATE`** — *"TRUNCATE will not fire any `ON DELETE` triggers"*, and a TRUNCATE trigger *"though only `FOR EACH STATEMENT`"*, so rev 1.2's row-level pair could be bypassed by one bulk statement; a statement-level `BEFORE TRUNCATE` guard is added, fires *"before any truncation happens"* under `ACCESS EXCLUSIVE`, and the review records what it cannot do (`DISABLE TRIGGER`/`DROP TRIGGER`/`DROP TABLE`/`session_replication_role = replica`, all owner- or superuser-level) with **no tamper-proof or WORM claim made anywhere** and an explicit decision **not** to use `ENABLE ALWAYS`. A bonus finding: with no incoming foreign key, no `TRUNCATE … CASCADE` can reach this table, whereas rev 1.1's edge would have allowed one statement to wipe the evidence. **(B) concurrency** — rev 1.2's `IF NOT EXISTS (SELECT …)` is an unlocked snapshot read, and the exact schedule in which an acceptance commits alongside a `deleteAdminUserAction` (`admin/actions.ts:253-302`, which takes the `users` row lock **last**) is tabulated. The guard now issues `PERFORM 1 FROM "users" … FOR KEY SHARE`, verified (not assumed) against the manual: key-share conflicts with the `FOR UPDATE` a `DELETE` takes, does **not** conflict with the `FOR NO KEY UPDATE` of an ordinary `users` column write (`users.id` is the only FK-referenced unique) — *that last clause was wrong about `users.email` and is superseded by rev 1.4's §6.8.4* — and under Read Committed a committed concurrent deletion yields *no row*, so the guard fails closed. Both interleavings are worked through: deletion-first aborts the acceptance transaction; acceptance-first lets the deletion proceed afterwards, preserving §6.3's evidence-outlives-the-account. Supporting edits: §0 (two new numbered findings), §1 (ten doc pages + three repository reads + the `TRUNCATE`/isolation greps), §6.7 (Option B cells, invariants 3/4/8 rewritten, 9-11 added, amendment note), §7 (four triggers on two functions, revised SQL and comments, bulk-path and rewritten honest-limits paragraphs), §8.4 (four-way outcome table incl. `40001`), §8.5 rule 6, §11 (five new/updated tamper rows), §12 (TRUNCATE, three concurrency cases, a `pg_trigger` catalog assertion, migration-text gate), §13.3/§13.4/§13.5 (four triggers, three new authoring pitfalls, updated revert order), §14 (R15 rewritten, R19 revised, **new R20**), §15.4 (new confirmation table + four open verification items V1-V4), §16, §17. **§13.0, §13.2 and R9 remain untouched and unresolved; no database was contacted, no command run, and no §12 test is reported as executed.** |
| 1.4 | 2026-12-11 | Phase 2 Step 1, final technical correction (row-locking claim) | Document-only revision under the same restrictions and a deliberately narrower scope: **rev 1.3 asserted that an ordinary `users` column update — including `users.email` — takes `FOR NO KEY UPDATE` and therefore cannot collide with the subject guard's `FOR KEY SHARE` lock. Rev 1.4 verified that claim against the actual schema and it is wrong.** *Explicit Locking* §13.3.2 defines the `FOR UPDATE`-acquiring update set by whether a column has *"a unique index on them that can be used in a foreign key (so partial indexes and expressional indexes are not considered), but this may change in the future"* — an **eligibility** test, not a test of whether a foreign key exists. `schema.prisma:230` declares `email String @unique`, realised as `CREATE UNIQUE INDEX "users_email_key" ON "users"("email");` in `prisma/migrations/20261101102412_init/migration.sql:38` (plain, single-column, non-partial, non-expression), and those two indexes plus the non-unique `users_role_status_idx` are the whole inventory on `users`; nothing references the email key, and that is irrelevant to the rule. **So `users.id` and `users.email` are the key columns, and the admin email edit (`src/features/admin/actions.ts:201-208`, the only post-creation email writer in `src/`) does collide with the guard in both directions**, while every other column write on the row still does not. **Effect: contention wording only.** The correction makes rev 1.3's design serialise *more* than it claimed, never less, so the deletion race stays closed, `FOR KEY SHARE` stays the right mode, no invariant is weakened, and no architectural, schema, business, legal or policy decision is reopened; the deadlock analysis is unchanged because both paths touch exactly one `users` row. **New §6.8.4** states the rule, the evidence, what changes and what does not, and what remains unverified; supporting corrections: §0 defect 2, §1 (the rev 1.4 reads block, including the PostgreSQL source hunt that failed to locate the implementing function), §6.7 invariant 10 and the rev 1.4 amendment note, §6.8 intro, §6.8.2 fact C3 (rewritten) + answer 2 + closing paragraph, §7's `FOR KEY SHARE` SQL comment (comment text only, no statement changed), §8.4, §12 case 7 split into a non-key "does not wait" and a key-column "does wait" assertion, §13.4, §14 R20 (items (a) and new (e) + duties), §15.4 (V3 wording, V1-V4 still open), §16, §17. **New open item V5 in the new §15.5**: the collision is reasoned from the manual and this repository's DDL, **not observed** — no database was connected to, no SQL was executed, no scratch experiment run, and no §12 test is reported as passing. **§13.0 and §13.2 stay byte-for-byte untouched; the migration-history discrepancy remains an unresolved HARD BLOCKER; Phase 2 Step 2 has not started.** |
