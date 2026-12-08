-- Seller verification: the explicit review states, the phone handoff link, and the audit label
-- for an administrator asking for one capture back.
--
-- NOT APPLIED. Prepared for approval; applying it is a write to the live database and needs the
-- go-ahead. Nothing in the application depends on it being applied until a submission is made
-- against the new labels.
--
-- Why these values and nothing else:
--
-- 1. "PENDING_REVIEW" and "RESUBMISSION_REQUIRED" (vendor_verification_status)
--    The review flow has five real states — not submitted, submitted, approved, rejected, and
--    "send these specific captures back". Three of them were being spelled with combinations of
--    `vendor.status`, `verification_status` and a nullable timestamp, which meant every screen had
--    to re-derive the answer and could disagree with the next one. Naming the two missing states
--    costs nothing (an enum label is not a column) and removes the guesswork. `ProductStatus`
--    already uses PENDING_REVIEW for the same idea.
--
-- 2. "SUBMITTED" is left in place, not dropped.
--    Rows written by the previous code hold that label. Dropping an enum value rewrites the table,
--    and the migration below converts them instead, so the value is retired by data rather than by
--    schema. It stays in `schema.prisma` so a database that has not run this migration yet still
--    deserializes.
--
-- 3. "VERIFICATION_HANDOFF" (account_token_purpose)
--    Reserved and unused. The desktop-to-phone face-capture link gets its own table
--    (`vendor_verification_handoffs`, created in the migration after this one) because it has to
--    carry the vendor whose session continues and an attempts counter, and because a verification
--    link should not be redeemable by any authentication code path. The label is added here so a
--    database that already ran an earlier draft of this file matches `schema.prisma`; Postgres
--    cannot remove an enum value once added, so it stays declared.
--
-- 4. "VENDOR_RESUBMISSION_REQUESTED" (audit_action)
--    An administrator asking for one specific document back is a different decision from rejecting
--    the application, and the audit trail has to say which one happened. `COURIER_RESUBMISSION_
--    REQUESTED` is the identical precedent on the delivery side.
--
-- Additive only: no column is dropped or narrowed. Each value is appended, so it lands after the
-- labels a live database already holds; a database rebuilt straight from `schema.prisma` orders them
-- as declared there instead. Prisma's own diff treats enum order as non-material and reports no
-- drift either way. The rows that read the new labels are updated in the following migration, because
-- Postgres refuses to *use* a freshly added enum value inside the transaction that added it.

-- AlterEnum
ALTER TYPE "AccountTokenPurpose" ADD VALUE IF NOT EXISTS 'VERIFICATION_HANDOFF';

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VENDOR_RESUBMISSION_REQUESTED';

-- AlterEnum
ALTER TYPE "VendorVerificationStatus" ADD VALUE IF NOT EXISTS 'PENDING_REVIEW';

-- AlterEnum
ALTER TYPE "VendorVerificationStatus" ADD VALUE IF NOT EXISTS 'RESUBMISSION_REQUIRED';

-- AlterEnum
-- The honest name for the state a freshly created vendor row is in. `PENDING` read as "somebody is
-- waiting on this", which is what PENDING_REVIEW means; a seller who has uploaded nothing is not
-- waiting on anybody. The column default is moved onto this label in the following migration.
ALTER TYPE "VendorVerificationStatus" ADD VALUE IF NOT EXISTS 'NOT_SUBMITTED';
