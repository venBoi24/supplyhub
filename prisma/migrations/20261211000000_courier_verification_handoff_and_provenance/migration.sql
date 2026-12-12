-- Courier desktop-to-phone verification handoff, capture provenance, and vehicle ownership.
--
-- Additive only: no existing table, column, index, constraint, or row is altered.
-- The driving-licence number and class already live on courier_profiles and stay there;
-- this file deliberately adds no duplicate licence columns anywhere.
--
-- Prisma migrate deploy runs this whole file in one transaction. The new
-- DeliveryDocumentType label is never USED inside this file, so PostgreSQL's
-- transactional ADD VALUE rule (>= 12, server is 17.11) is satisfied.
--
-- The handoff table mirrors vendor_verification_handoffs: the token is stored only as
-- its SHA-256, it is single-use, ten-minute-lived, attempt-limited, bound to the
-- courier (never an application id), and carries no personal data. started_at records
-- the camera opening on the phone; cancelled_at distinguishes a deliberate retire from
-- a natural expiry.

-- AlterEnum
ALTER TYPE "public"."DeliveryDocumentType" ADD VALUE 'VEHICLE_AUTHORIZATION';

-- CreateEnum
CREATE TYPE "public"."CourierHandoffSlot" AS ENUM ('NATIONAL_ID_FRONT', 'NATIONAL_ID_BACK', 'SELFIE', 'DRIVING_LICENCE', 'VEHICLE_PHOTO', 'VEHICLE_REGISTRATION', 'VEHICLE_AUTHORIZATION');

-- CreateEnum
CREATE TYPE "public"."DocumentCaptureMethod" AS ENUM ('CAMERA', 'FILE_UPLOAD');

-- CreateEnum
CREATE TYPE "public"."DocumentCaptureSurface" AS ENUM ('DESKTOP', 'MOBILE_DIRECT', 'MOBILE_HANDOFF');

-- CreateEnum
CREATE TYPE "public"."VehicleOwnerType" AS ENUM ('SELF', 'OTHER_PERSON', 'OTHER_COMPANY');

-- CreateTable
CREATE TABLE "public"."courier_verification_handoffs" (
    "id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "slot" "public"."CourierHandoffSlot" NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "redeemed_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courier_verification_handoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "courier_verification_handoffs_token_hash_key" ON "public"."courier_verification_handoffs"("token_hash");

-- CreateIndex
CREATE INDEX "courier_verification_handoffs_courier_id_slot_idx" ON "public"."courier_verification_handoffs"("courier_id", "slot");

-- CreateIndex
CREATE INDEX "courier_verification_handoffs_expires_at_idx" ON "public"."courier_verification_handoffs"("expires_at");

-- AddForeignKey
ALTER TABLE "public"."courier_verification_handoffs" ADD CONSTRAINT "courier_verification_handoffs_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "public"."courier_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."courier_verification_handoffs" ADD CONSTRAINT "courier_verification_handoffs_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "public"."courier_documents" ADD COLUMN "capture_method" "public"."DocumentCaptureMethod";

-- AlterTable
ALTER TABLE "public"."courier_documents" ADD COLUMN "capture_surface" "public"."DocumentCaptureSurface";

-- AlterTable
ALTER TABLE "public"."delivery_vehicles" ADD COLUMN "owner_type" "public"."VehicleOwnerType";

-- AlterTable
ALTER TABLE "public"."delivery_vehicles" ADD COLUMN "owner_name" VARCHAR(120);
