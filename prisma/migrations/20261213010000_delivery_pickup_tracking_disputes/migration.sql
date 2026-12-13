-- Delivery Management phases 4-8: two-party pickup confirmations, live location
-- pings, dispute queue, completion-code recipient binding, and fee reference.
--
-- NOT APPLIED. The only database this repository can reach is the shared
-- production Supabase pooler, and the delivery engine must not be exercised
-- there. Apply this file only to an authorised isolated/local database, with
-- `npx prisma migrate deploy`, after verifying the target with
-- `npx prisma migrate status`. Until then the application runs with these
-- features inert: the tables below do not exist, so handover confirmation,
-- location pings, disputes, and fee references will report errors instead of
-- silently succeeding.
--
-- Purely additive: two enum values (never used inside this file, satisfying
-- PostgreSQL's same-transaction rule), one new enum type, three new tables, two
-- nullable columns. No existing row, column value, or constraint is rewritten
-- or dropped. `DeliveryDisputeStatus` and `DeliveryDisputeParty` already exist
-- from 20261202000000_delivery_m1_core and are reused unchanged.

-- AlterEnum
ALTER TYPE "public"."ShipmentStatus" ADD VALUE 'ARRIVED_AT_DESTINATION' BEFORE 'DELIVERED';

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE 'SHIPMENT_PICKUP_CONFIRMED';

-- CreateEnum
CREATE TYPE "public"."PickupConfirmationParty" AS ENUM ('SELLER', 'COURIER');

-- AlterTable
ALTER TABLE "public"."delivery_proofs" ADD COLUMN "recipient_user_id" UUID;

-- AlterTable
ALTER TABLE "public"."delivery_fee_records" ADD COLUMN "transaction_reference" VARCHAR(120);

-- CreateTable
CREATE TABLE "public"."shipment_pickup_confirmations" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "assignment_id" UUID,
    "party" "public"."PickupConfirmationParty" NOT NULL,
    "actor_id" UUID NOT NULL,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "accuracy_meters" INTEGER,
    "created_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_pickup_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."shipment_location_pings" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "assignment_id" UUID,
    "courier_id" UUID NOT NULL,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "accuracy_meters" INTEGER,
    "recorded_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_location_pings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."delivery_disputes" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "opened_by_id" UUID NOT NULL,
    "party" "public"."DeliveryDisputeParty" NOT NULL,
    "status" "public"."DeliveryDisputeStatus" NOT NULL DEFAULT 'OPEN',
    "reason" VARCHAR(500) NOT NULL,
    "detail" TEXT,
    "resolved_by_id" UUID,
    "resolution" TEXT,
    "resolved_at" TIMESTAMP(6) WITH TIME ZONE,
    "created_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) WITH TIME ZONE NOT NULL,

    CONSTRAINT "delivery_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shipment_pickup_confirmations_shipment_id_party_key" ON "public"."shipment_pickup_confirmations"("shipment_id", "party");

-- CreateIndex
CREATE INDEX "shipment_location_pings_shipment_id_recorded_at_idx" ON "public"."shipment_location_pings"("shipment_id", "recorded_at");

-- CreateIndex
CREATE INDEX "shipment_location_pings_recorded_at_idx" ON "public"."shipment_location_pings"("recorded_at");

-- CreateIndex
CREATE INDEX "delivery_disputes_shipment_id_status_idx" ON "public"."delivery_disputes"("shipment_id", "status");

-- CreateIndex
CREATE INDEX "delivery_disputes_status_created_at_idx" ON "public"."delivery_disputes"("status", "created_at");

-- AddForeignKey
ALTER TABLE "public"."shipment_pickup_confirmations" ADD CONSTRAINT "shipment_pickup_confirmations_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."shipment_pickup_confirmations" ADD CONSTRAINT "shipment_pickup_confirmations_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."shipment_location_pings" ADD CONSTRAINT "shipment_location_pings_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."shipment_location_pings" ADD CONSTRAINT "shipment_location_pings_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "public"."courier_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."delivery_disputes" ADD CONSTRAINT "delivery_disputes_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."delivery_disputes" ADD CONSTRAINT "delivery_disputes_opened_by_id_fkey" FOREIGN KEY ("opened_by_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."delivery_disputes" ADD CONSTRAINT "delivery_disputes_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
