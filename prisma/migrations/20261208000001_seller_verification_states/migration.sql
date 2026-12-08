-- Name the two verification states that were previously spelled with other columns.
--
-- NOT APPLIED, and deliberately its own migration: Postgres refuses to *use* an enum value inside
-- the transaction that added it, so the labels are added by
-- `20261208000000_verification_device_handoff` and read here.
--
-- `SUBMITTED` was the only way an application said "waiting for a decision", which left every
-- screen to guess whether a `REJECTED` shop had been refused outright or merely asked for a clearer
-- photograph. A seller in that second case is not rejected: they have a specific capture to retake
-- and no appeal to file.
--
-- Rows are idempotent — running this twice changes nothing the second time — and no row is deleted
-- or narrowed. The old `SUBMITTED` label stays in the enum so a database that has not run this
-- migration yet still deserializes.

-- UpdateFilledEnumColumn
UPDATE "vendors"
SET "verification_status" = 'PENDING_REVIEW'::"VendorVerificationStatus"
WHERE "verification_status" = 'SUBMITTED'::"VendorVerificationStatus";

-- UpdateFilledEnumColumn
UPDATE "vendors"
SET "verification_status" = 'NOT_SUBMITTED'::"VendorVerificationStatus"
WHERE "verification_status" = 'PENDING'::"VendorVerificationStatus";

-- New rows start at NOT_SUBMITTED rather than at a label that reads as "somebody owes you a
-- decision". Matching `schema.prisma`, which moved the same default.
ALTER TABLE "vendors" ALTER COLUMN "verification_status" SET DEFAULT 'NOT_SUBMITTED'::"VendorVerificationStatus";

-- Applications that were told "send this capture back" were recorded as a rejection with the shop
-- returned to onboarding. The document rows carry the honest signal.
UPDATE "vendors" AS v
SET "verification_status" = 'RESUBMISSION_REQUIRED'::"VendorVerificationStatus"
WHERE v."verification_status" = 'REJECTED'::"VendorVerificationStatus"
  AND v."status" = 'ONBOARDING'::"VendorStatus"
  AND EXISTS (
    SELECT 1
    FROM "vendor_documents" AS d
    WHERE d."vendor_id" = v."id"
      AND d."deleted_at" IS NULL
      AND d."status" = 'RESUBMISSION_REQUIRED'::"DeliveryDocumentStatus"
  );
