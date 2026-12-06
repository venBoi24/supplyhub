
-- CreateEnum
CREATE TYPE "CourierAccountStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "CourierApplicationStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "CourierAvailability" AS ENUM ('OFFLINE', 'ONLINE', 'ON_DELIVERY');

-- CreateEnum
CREATE TYPE "CompanyDriverStatus" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED', 'REMOVED');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('BICYCLE', 'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK', 'OTHER');

-- CreateEnum
CREATE TYPE "DeliveryProviderType" AS ENUM ('SUPPLYHUB_COURIER', 'SELLER', 'EXTERNAL_COMPANY');

-- CreateEnum
CREATE TYPE "DeliveryDocumentType" AS ENUM ('PROFILE_PHOTO', 'NATIONAL_ID', 'NIDA_CARD', 'DRIVING_LICENCE', 'PASSPORT', 'VEHICLE_PHOTO', 'VEHICLE_REGISTRATION', 'BUSINESS_REGISTRATION_CERT', 'BUSINESS_LICENCE', 'TAX_CERTIFICATE', 'REPRESENTATIVE_ID', 'OTHER');

-- CreateEnum
CREATE TYPE "DeliveryDocumentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('PENDING', 'READY_FOR_PICKUP', 'ASSIGNED', 'ACCEPTED', 'ARRIVED_AT_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ShipmentAssignmentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "DeliveryProofType" AS ENUM ('OTP', 'PHOTO', 'RECIPIENT_CONFIRMATION', 'SIGNATURE');

-- CreateEnum
CREATE TYPE "DeliveryFailureReason" AS ENUM ('BUYER_UNAVAILABLE', 'INCORRECT_ADDRESS', 'BUYER_REFUSED', 'UNREACHABLE_DESTINATION', 'PACKAGE_DAMAGED', 'PACKAGE_LOST', 'SELLER_NOT_READY', 'COURIER_CANCELLED', 'EXTERNAL_PROVIDER_FAILURE', 'OTHER');

-- CreateEnum
CREATE TYPE "DeliveryPricingType" AS ENUM ('FLAT', 'ZONE', 'DISTANCE', 'WEIGHT', 'SELLER_SPECIFIC', 'FREE');

-- CreateEnum
CREATE TYPE "CourierEarningStatus" AS ENUM ('PENDING', 'AVAILABLE', 'PAID', 'REVERSED');

-- CreateEnum
CREATE TYPE "CourierPayoutStatus" AS ENUM ('PENDING', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'REJECTED', 'CANCELLED', 'RECONCILED');

-- CreateEnum
CREATE TYPE "DeliveryDisputeStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'AWAITING_EVIDENCE', 'RESOLVED', 'REJECTED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DeliveryDisputeParty" AS ENUM ('BUYER', 'SELLER', 'COURIER', 'DELIVERY_COMPANY', 'PLATFORM');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UserRole" ADD VALUE 'COURIER';
ALTER TYPE "UserRole" ADD VALUE 'DELIVERY_COMPANY';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DeliveryMethod" ADD VALUE 'STANDARD';
ALTER TYPE "DeliveryMethod" ADD VALUE 'SELLER_DELIVERY';
ALTER TYPE "DeliveryMethod" ADD VALUE 'STORE_PICKUP';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'COURIER_APPLICATION_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_APPLICATION_REVIEW_STARTED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_RESUBMISSION_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_DOCUMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_DOCUMENT_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_COMPANY_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_COMPANY_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_COMPANY_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_COMPANY_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_COMPANY_DRIVER_LINKED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_COMPANY_DRIVER_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_READY_FOR_PICKUP';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_REASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_ASSIGNMENT_ACCEPTED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_ASSIGNMENT_DECLINED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_STATUS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_ATTEMPT_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_RETRY_SCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_DELIVERED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_RETURNED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIPMENT_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_PROOF_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_PRICING_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_ZONE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_EARNING_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_EARNING_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_PAYOUT_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_PAYOUT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_PAYOUT_PAID';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_PAYOUT_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_PAYOUT_RECONCILED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_DISPUTE_OPENED';
ALTER TYPE "AuditAction" ADD VALUE 'DELIVERY_DISPUTE_RESOLVED';

-- CreateTable
CREATE TABLE "buyer_addresses" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" VARCHAR(40) NOT NULL DEFAULT 'Home',
    "recipient_name" VARCHAR(120) NOT NULL,
    "contact_phone" VARCHAR(20) NOT NULL,
    "address_line1" VARCHAR(200) NOT NULL,
    "address_line2" VARCHAR(200),
    "city" VARCHAR(80) NOT NULL,
    "region" VARCHAR(80) NOT NULL,
    "district" VARCHAR(80),
    "ward" VARCHAR(80),
    "postal_code" VARCHAR(20),
    "country_code" VARCHAR(2) NOT NULL,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "buyer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "vendor_id" UUID,
    "legal_name" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "date_of_birth" DATE,
    "residential_address" TEXT,
    "region" VARCHAR(80) NOT NULL,
    "district" VARCHAR(80) NOT NULL,
    "experience_note" TEXT,
    "status" "CourierAccountStatus" NOT NULL DEFAULT 'PENDING',
    "availability" "CourierAvailability" NOT NULL DEFAULT 'OFFLINE',
    "location_consent_at" TIMESTAMPTZ(6),
    "last_latitude" DECIMAL(10,7),
    "last_longitude" DECIMAL(10,7),
    "last_location_at" TIMESTAMPTZ(6),
    "approved_at" TIMESTAMPTZ(6),
    "suspended_at" TIMESTAMPTZ(6),
    "suspension_reason" TEXT,
    "deactivated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "courier_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_applications" (
    "id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "status" "CourierApplicationStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(6),
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_id" UUID,
    "review_note" TEXT,
    "rejection_reason" TEXT,
    "resubmission_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "courier_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_documents" (
    "id" UUID NOT NULL,
    "courier_application_id" UUID,
    "company_id" UUID,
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

    CONSTRAINT "courier_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_companies" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "slug" VARCHAR(180) NOT NULL,
    "registration_number" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "phone" VARCHAR(20) NOT NULL,
    "email" VARCHAR(160) NOT NULL,
    "address_line1" VARCHAR(200) NOT NULL,
    "address_line2" VARCHAR(200),
    "city" VARCHAR(80) NOT NULL,
    "region" VARCHAR(80) NOT NULL,
    "district" VARCHAR(80),
    "country_code" VARCHAR(2) NOT NULL,
    "status" "CourierAccountStatus" NOT NULL DEFAULT 'PENDING',
    "submitted_at" TIMESTAMPTZ(6),
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_id" UUID,
    "review_note" TEXT,
    "rejection_reason" TEXT,
    "resubmission_count" INTEGER NOT NULL DEFAULT 0,
    "approved_at" TIMESTAMPTZ(6),
    "suspended_at" TIMESTAMPTZ(6),
    "suspension_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "delivery_companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_company_drivers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "status" "CompanyDriverStatus" NOT NULL DEFAULT 'INVITED',
    "invited_by_id" UUID,
    "invited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMPTZ(6),
    "suspended_at" TIMESTAMPTZ(6),
    "removed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "delivery_company_drivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_vehicles" (
    "id" UUID NOT NULL,
    "courier_id" UUID,
    "company_id" UUID,
    "type" "VehicleType" NOT NULL,
    "make" VARCHAR(80),
    "model" VARCHAR(80),
    "plate_number" VARCHAR(24),
    "country_code" VARCHAR(2) NOT NULL,
    "photo_key" VARCHAR(200),
    "registration_key" VARCHAR(200),
    "insurance_expires_at" TIMESTAMPTZ(6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "delivery_vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" UUID NOT NULL,
    "shipment_number" VARCHAR(32) NOT NULL,
    "tracking_number" VARCHAR(40),
    "order_id" UUID NOT NULL,
    "vendor_order_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'PENDING',
    "providerType" "DeliveryProviderType" NOT NULL DEFAULT 'SUPPLYHUB_COURIER',
    "deliveryMethod" "DeliveryMethod" NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "delivery_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "pricing_rule_key" VARCHAR(120),
    "pickup_name" VARCHAR(160) NOT NULL,
    "pickup_contact_name" VARCHAR(120),
    "pickup_contact_phone" VARCHAR(20),
    "pickup_address_line1" VARCHAR(200) NOT NULL,
    "pickup_address_line2" VARCHAR(200),
    "pickup_city" VARCHAR(80),
    "pickup_region" VARCHAR(80),
    "pickup_country_code" VARCHAR(2) NOT NULL,
    "pickup_latitude" DECIMAL(10,7),
    "pickup_longitude" DECIMAL(10,7),
    "recipient_name" VARCHAR(120) NOT NULL,
    "recipient_phone" VARCHAR(20),
    "recipient_email" VARCHAR(160),
    "dropoff_address_line1" VARCHAR(200) NOT NULL,
    "dropoff_address_line2" VARCHAR(200),
    "dropoff_city" VARCHAR(80) NOT NULL,
    "dropoff_region" VARCHAR(80) NOT NULL,
    "dropoff_postal_code" VARCHAR(20),
    "dropoff_country_code" VARCHAR(2) NOT NULL,
    "dropoff_latitude" DECIMAL(10,7),
    "dropoff_longitude" DECIMAL(10,7),
    "delivery_instructions" TEXT,
    "package_count" INTEGER NOT NULL DEFAULT 1,
    "weight_grams" INTEGER,
    "vehicle_id" UUID,
    "failure_reason" "DeliveryFailureReason",
    "failure_note" TEXT,
    "failure_count" INTEGER NOT NULL DEFAULT 0,
    "estimated_delivery_at" TIMESTAMPTZ(6),
    "ready_for_pickup_at" TIMESTAMPTZ(6),
    "picked_up_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "failed_at" TIMESTAMPTZ(6),
    "returned_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_items" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_assignments" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "courier_id" UUID,
    "company_id" UUID,
    "status" "ShipmentAssignmentStatus" NOT NULL DEFAULT 'PENDING',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "assigned_by_id" UUID,
    "note" TEXT,
    "expires_at" TIMESTAMPTZ(6),
    "accepted_at" TIMESTAMPTZ(6),
    "declined_at" TIMESTAMPTZ(6),
    "decline_reason" TEXT,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shipment_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_status_history" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "from_status" "ShipmentStatus",
    "to_status" "ShipmentStatus" NOT NULL,
    "attempt_number" INTEGER,
    "failure_reason" "DeliveryFailureReason",
    "actor_id" UUID,
    "actor_role" "UserRole",
    "note" TEXT,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_proofs" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "type" "DeliveryProofType" NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "otp_hash" VARCHAR(128),
    "otp_expires_at" TIMESTAMPTZ(6),
    "otp_verified_at" TIMESTAMPTZ(6),
    "otp_attempts" INTEGER NOT NULL DEFAULT 0,
    "recipient_name" VARCHAR(120),
    "photo_key" VARCHAR(200),
    "signature_key" VARCHAR(200),
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "notes" TEXT,
    "captured_by_id" UUID,
    "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "title_key" VARCHAR(120) NOT NULL,
    "body_key" VARCHAR(160) NOT NULL,
    "data" JSONB,
    "dedupe_key" VARCHAR(160),
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "buyer_addresses_user_id_deleted_at_idx" ON "buyer_addresses"("user_id", "deleted_at");

-- CreateIndex
CREATE INDEX "buyer_addresses_user_id_is_default_idx" ON "buyer_addresses"("user_id", "is_default");

-- CreateIndex
CREATE UNIQUE INDEX "courier_profiles_user_id_key" ON "courier_profiles"("user_id");

-- CreateIndex
CREATE INDEX "courier_profiles_status_availability_idx" ON "courier_profiles"("status", "availability");

-- CreateIndex
CREATE INDEX "courier_profiles_region_district_idx" ON "courier_profiles"("region", "district");

-- CreateIndex
CREATE INDEX "courier_profiles_vendor_id_status_idx" ON "courier_profiles"("vendor_id", "status");

-- CreateIndex
CREATE INDEX "courier_applications_status_created_at_idx" ON "courier_applications"("status", "created_at");

-- CreateIndex
CREATE INDEX "courier_applications_courier_id_created_at_idx" ON "courier_applications"("courier_id", "created_at");

-- CreateIndex
CREATE INDEX "courier_applications_reviewed_by_id_idx" ON "courier_applications"("reviewed_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "courier_documents_storage_key_key" ON "courier_documents"("storage_key");

-- CreateIndex
CREATE INDEX "courier_documents_courier_application_id_type_idx" ON "courier_documents"("courier_application_id", "type");

-- CreateIndex
CREATE INDEX "courier_documents_company_id_type_idx" ON "courier_documents"("company_id", "type");

-- CreateIndex
CREATE INDEX "courier_documents_status_created_at_idx" ON "courier_documents"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_companies_user_id_key" ON "delivery_companies"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_companies_slug_key" ON "delivery_companies"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_companies_registration_number_key" ON "delivery_companies"("registration_number");

-- CreateIndex
CREATE INDEX "delivery_companies_status_created_at_idx" ON "delivery_companies"("status", "created_at");

-- CreateIndex
CREATE INDEX "delivery_companies_region_status_idx" ON "delivery_companies"("region", "status");

-- CreateIndex
CREATE INDEX "delivery_company_drivers_courier_id_status_idx" ON "delivery_company_drivers"("courier_id", "status");

-- CreateIndex
CREATE INDEX "delivery_company_drivers_company_id_status_idx" ON "delivery_company_drivers"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_company_drivers_company_id_courier_id_key" ON "delivery_company_drivers"("company_id", "courier_id");

-- CreateIndex
CREATE INDEX "delivery_vehicles_courier_id_active_idx" ON "delivery_vehicles"("courier_id", "active");

-- CreateIndex
CREATE INDEX "delivery_vehicles_company_id_active_idx" ON "delivery_vehicles"("company_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_vehicles_country_code_plate_number_key" ON "delivery_vehicles"("country_code", "plate_number");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_shipment_number_key" ON "shipments"("shipment_number");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_tracking_number_key" ON "shipments"("tracking_number");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_vendor_order_id_key" ON "shipments"("vendor_order_id");

-- CreateIndex
CREATE INDEX "shipments_order_id_idx" ON "shipments"("order_id");

-- CreateIndex
CREATE INDEX "shipments_vendor_id_status_idx" ON "shipments"("vendor_id", "status");

-- CreateIndex
CREATE INDEX "shipments_status_created_at_idx" ON "shipments"("status", "created_at");

-- CreateIndex
CREATE INDEX "shipments_providerType_status_idx" ON "shipments"("providerType", "status");

-- CreateIndex
CREATE INDEX "shipment_items_order_item_id_idx" ON "shipment_items"("order_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "shipment_items_shipment_id_order_item_id_key" ON "shipment_items"("shipment_id", "order_item_id");

-- CreateIndex
CREATE INDEX "shipment_assignments_shipment_id_is_active_idx" ON "shipment_assignments"("shipment_id", "is_active");

-- CreateIndex
CREATE INDEX "shipment_assignments_courier_id_status_idx" ON "shipment_assignments"("courier_id", "status");

-- CreateIndex
CREATE INDEX "shipment_assignments_courier_id_created_at_idx" ON "shipment_assignments"("courier_id", "created_at");

-- CreateIndex
CREATE INDEX "shipment_assignments_company_id_status_idx" ON "shipment_assignments"("company_id", "status");

-- CreateIndex
CREATE INDEX "shipment_status_history_shipment_id_created_at_idx" ON "shipment_status_history"("shipment_id", "created_at");

-- CreateIndex
CREATE INDEX "shipment_status_history_to_status_created_at_idx" ON "shipment_status_history"("to_status", "created_at");

-- CreateIndex
CREATE INDEX "delivery_proofs_shipment_id_captured_at_idx" ON "delivery_proofs"("shipment_id", "captured_at");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_proofs_shipment_id_type_attempt_key" ON "delivery_proofs"("shipment_id", "type", "attempt");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_type_idx" ON "notifications"("user_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

-- AddForeignKey
ALTER TABLE "buyer_addresses" ADD CONSTRAINT "buyer_addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_profiles" ADD CONSTRAINT "courier_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_profiles" ADD CONSTRAINT "courier_profiles_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_applications" ADD CONSTRAINT "courier_applications_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_applications" ADD CONSTRAINT "courier_applications_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_documents" ADD CONSTRAINT "courier_documents_courier_application_id_fkey" FOREIGN KEY ("courier_application_id") REFERENCES "courier_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_documents" ADD CONSTRAINT "courier_documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "delivery_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_documents" ADD CONSTRAINT "courier_documents_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_companies" ADD CONSTRAINT "delivery_companies_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_companies" ADD CONSTRAINT "delivery_companies_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_company_drivers" ADD CONSTRAINT "delivery_company_drivers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "delivery_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_company_drivers" ADD CONSTRAINT "delivery_company_drivers_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_company_drivers" ADD CONSTRAINT "delivery_company_drivers_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_vehicles" ADD CONSTRAINT "delivery_vehicles_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_vehicles" ADD CONSTRAINT "delivery_vehicles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "delivery_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_vendor_order_id_fkey" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "delivery_vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_assignments" ADD CONSTRAINT "shipment_assignments_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_assignments" ADD CONSTRAINT "shipment_assignments_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_assignments" ADD CONSTRAINT "shipment_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "delivery_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_assignments" ADD CONSTRAINT "shipment_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_status_history" ADD CONSTRAINT "shipment_status_history_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_status_history" ADD CONSTRAINT "shipment_status_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_proofs" ADD CONSTRAINT "delivery_proofs_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_proofs" ADD CONSTRAINT "delivery_proofs_captured_by_id_fkey" FOREIGN KEY ("captured_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

