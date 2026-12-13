-- Delivery Person Account Management (Phase 2).
--
-- Additive only. No existing table, column, index, constraint, enum value, or
-- row is altered or removed. Three additions:
--   1. Explicit registration source on courier_profiles (INDEPENDENT / SELLER_MANAGED),
--      with a backfill from the verified existing relationship (vendor_id IS NOT NULL).
--   2. courier_vendor_links: the seller-managed invitation/consent/association-lifecycle
--      record (hashed single-use token, expiry, acceptance, revocation, removal).
--   3. delivery_fee_records: the record of a delivery fee settled directly between
--      buyer and courier. No payment, commission, or payout table is touched.
--
-- Data-modification review: the only writes to existing data are
--   (a) ALTER TABLE .. ADD COLUMN with defaults (existing rows receive
--       registration_source 'INDEPENDENT' and an empty fee_collection_methods), and
--   (b) one UPDATE that flips registration_source to 'SELLER_MANAGED' for rows whose
--       vendor_id is NOT NULL (the verified association), and
--   (c) one INSERT that synthesises an ACTIVE lifecycle row for each such existing
--       association so history is complete from day one.
-- Nothing is deleted; existing column values are never rewritten.
--
-- Prisma migrate deploy runs this file in one transaction. The ALTER TYPE ..
-- ADD VALUE labels below are never used inside this file, so PostgreSQL's
-- same-transaction rule (>= 12, server is 17.11) is satisfied; the new types
-- created with CREATE TYPE are usable immediately, which is what the backfill
-- relies on.

-- CreateEnum
CREATE TYPE "public"."CourierRegistrationSource" AS ENUM ('INDEPENDENT', 'SELLER_MANAGED');

-- CreateEnum
CREATE TYPE "public"."CourierLinkStatus" AS ENUM ('INVITED', 'ACTIVE', 'REVOKED', 'REMOVED');

-- CreateEnum
CREATE TYPE "public"."DeliveryFeeCollectionMethod" AS ENUM ('CASH', 'MOBILE_MONEY', 'OTHER');

-- CreateEnum
CREATE TYPE "public"."DeliveryFeeConfirmationStatus" AS ENUM ('PENDING', 'CONFIRMED');

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE 'COURIER_INVITATION_CREATED';

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE 'COURIER_INVITATION_ACCEPTED';

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE 'COURIER_INVITATION_REVOKED';

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE 'COURIER_ASSOCIATION_REMOVED';

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE 'DELIVERY_FEE_RECORDED';

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE 'DELIVERY_FEE_CONFIRMED';

-- AlterTable
ALTER TABLE "public"."courier_profiles"
  ADD COLUMN "registration_source" "public"."CourierRegistrationSource" NOT NULL DEFAULT 'INDEPENDENT',
  ADD COLUMN "fee_collection_methods" "public"."DeliveryFeeCollectionMethod"[];

-- Backfill: a courier who already belongs to a seller registered seller-managed.
-- Based on the verified relationship (vendor_id IS NOT NULL), never on assumption.
UPDATE "public"."courier_profiles"
SET "registration_source" = 'SELLER_MANAGED'
WHERE "vendor_id" IS NOT NULL;

-- CreateTable
CREATE TABLE "public"."courier_vendor_links" (
    "id" UUID NOT NULL,
    "courier_id" UUID,
    "vendor_id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "status" "public"."CourierLinkStatus" NOT NULL DEFAULT 'INVITED',
    "token_hash" VARCHAR(128),
    "expires_at" TIMESTAMP(6) WITH TIME ZONE,
    "invited_by_id" UUID,
    "invited_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(6) WITH TIME ZONE,
    "accepted_by_id" UUID,
    "revoked_at" TIMESTAMP(6) WITH TIME ZONE,
    "revoked_by_id" UUID,
    "removed_at" TIMESTAMP(6) WITH TIME ZONE,
    "removed_by_id" UUID,
    "removal_reason" TEXT,
    "created_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL,

    CONSTRAINT "courier_vendor_links_pkey" PRIMARY KEY ("id")
);

-- Backfill: one ACTIVE lifecycle row per pre-existing seller association so the
-- history starts complete. invited_by_id stays NULL for these synthesised rows.
INSERT INTO "public"."courier_vendor_links"
  ("id", "courier_id", "vendor_id", "email", "status", "invited_at", "created_at", "updated_at")
SELECT gen_random_uuid(), cp."id", cp."vendor_id", u."email", 'ACTIVE', cp."created_at", cp."created_at", CURRENT_TIMESTAMP
FROM "public"."courier_profiles" cp
JOIN "public"."users" u ON u."id" = cp."user_id"
WHERE cp."vendor_id" IS NOT NULL;

-- CreateTable
CREATE TABLE "public"."delivery_fee_records" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "expected_fee" DECIMAL(12,2) NOT NULL,
    "actual_fee" DECIMAL(12,2),
    "currency" VARCHAR(3) NOT NULL,
    "collection_method" "public"."DeliveryFeeCollectionMethod",
    "confirmation_status" "public"."DeliveryFeeConfirmationStatus" NOT NULL DEFAULT 'PENDING',
    "confirmed_at" TIMESTAMP(6) WITH TIME ZONE,
    "otp_proof_id" UUID,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL,

    CONSTRAINT "delivery_fee_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "courier_vendor_links_token_hash_key" ON "public"."courier_vendor_links"("token_hash");

-- CreateIndex
CREATE INDEX "courier_vendor_links_vendor_id_status_idx" ON "public"."courier_vendor_links"("vendor_id", "status");

-- CreateIndex
CREATE INDEX "courier_vendor_links_courier_id_status_idx" ON "public"."courier_vendor_links"("courier_id", "status");

-- CreateIndex
CREATE INDEX "courier_vendor_links_email_idx" ON "public"."courier_vendor_links"("email");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_fee_records_shipment_id_key" ON "public"."delivery_fee_records"("shipment_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_fee_records_otp_proof_id_key" ON "public"."delivery_fee_records"("otp_proof_id");

-- CreateIndex
CREATE INDEX "delivery_fee_records_courier_id_idx" ON "public"."delivery_fee_records"("courier_id");

-- AddForeignKey
ALTER TABLE "public"."courier_vendor_links"
  ADD CONSTRAINT "courier_vendor_links_courier_id_fkey" FOREIGN KEY ("courier_id")
  REFERENCES "public"."courier_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."courier_vendor_links"
  ADD CONSTRAINT "courier_vendor_links_vendor_id_fkey" FOREIGN KEY ("vendor_id")
  REFERENCES "public"."vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."courier_vendor_links"
  ADD CONSTRAINT "courier_vendor_links_invited_by_id_fkey" FOREIGN KEY ("invited_by_id")
  REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."courier_vendor_links"
  ADD CONSTRAINT "courier_vendor_links_accepted_by_id_fkey" FOREIGN KEY ("accepted_by_id")
  REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."courier_vendor_links"
  ADD CONSTRAINT "courier_vendor_links_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id")
  REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."courier_vendor_links"
  ADD CONSTRAINT "courier_vendor_links_removed_by_id_fkey" FOREIGN KEY ("removed_by_id")
  REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."delivery_fee_records"
  ADD CONSTRAINT "delivery_fee_records_shipment_id_fkey" FOREIGN KEY ("shipment_id")
  REFERENCES "public"."shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."delivery_fee_records"
  ADD CONSTRAINT "delivery_fee_records_courier_id_fkey" FOREIGN KEY ("courier_id")
  REFERENCES "public"."courier_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."delivery_fee_records"
  ADD CONSTRAINT "delivery_fee_records_otp_proof_id_fkey" FOREIGN KEY ("otp_proof_id")
  REFERENCES "public"."delivery_proofs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."delivery_fee_records"
  ADD CONSTRAINT "delivery_fee_records_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id")
  REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
