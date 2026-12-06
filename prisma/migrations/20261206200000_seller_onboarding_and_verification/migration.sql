-- Seller onboarding, verification documents, and the admin approval gate.
--
-- Additive only: no existing column is dropped or narrowed, and the one live vendor
-- keeps its current status, slug, products and orders. Apply after
-- 20261206000000_add_social_sign_in_and_otp.
--
-- Purpose: company details and shop details used to be two studio forms that both wrote
-- vendors.name, so saving one overwrote the other. The onboarding flow separates them,
-- which needs a place for the legal company name (company_name) plus timestamps that say
-- which steps are finished (the "no skipping steps" rule is enforced on the server from
-- these, never from the client). Verification needs real document rows: the previous
-- vendors.nida_key / business_licence_key columns could never be served back because no
-- storage key pattern or route accepted them, so uploads are recorded in vendor_documents,
-- a mirror of courier_documents, and reviewed by an administrator.

-- AlterEnum
-- ONBOARDING is appended last so a database rebuilt from schema.prisma matches this one.
ALTER TYPE "VendorStatus" ADD VALUE IF NOT EXISTS 'ONBOARDING';

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VENDOR_DOCUMENT_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VENDOR_DOCUMENT_REVIEWED';

-- AlterTable
ALTER TABLE "vendors" ADD COLUMN "company_name" TEXT;
ALTER TABLE "vendors" ADD COLUMN "company_completed_at" TIMESTAMPTZ(6);
ALTER TABLE "vendors" ADD COLUMN "shop_completed_at" TIMESTAMPTZ(6);
ALTER TABLE "vendors" ADD COLUMN "verification_submitted_at" TIMESTAMPTZ(6);

-- Existing shops only ever had one name, so it is both the shop and the company name until
-- the owner edits step 2.
UPDATE "vendors" SET "company_name" = "name";

-- CreateTable
CREATE TABLE "vendor_documents" (
    "id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "type" "DeliveryDocumentType" NOT NULL,
    "storage_key" VARCHAR(200) NOT NULL,
    "content_type" VARCHAR(64) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "status" "DeliveryDocumentStatus" NOT NULL DEFAULT 'PENDING',
    "review_note" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_id" UUID,
    "expires_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "vendor_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vendor_documents_storage_key_key" ON "vendor_documents"("storage_key");

-- CreateIndex
CREATE INDEX "vendor_documents_vendor_id_type_idx" ON "vendor_documents"("vendor_id", "type");

-- CreateIndex
CREATE INDEX "vendor_documents_status_created_at_idx" ON "vendor_documents"("status", "created_at");

-- CreateIndex
CREATE INDEX "vendor_documents_reviewed_by_id_idx" ON "vendor_documents"("reviewed_by_id");

-- AddForeignKey
ALTER TABLE "vendor_documents" ADD CONSTRAINT "vendor_documents_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_documents" ADD CONSTRAINT "vendor_documents_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
