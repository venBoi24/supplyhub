-- Withdraw the delivery company concept from the database.
--
-- SupplyHub has two delivery actors: an independent driver and a seller-managed
-- driver. The delivery company models, role, enum members and the company_id
-- columns on courier_documents, delivery_vehicles and shipment_assignments were
-- never used in either database (verified by pre-migration census: zero rows in
-- delivery_companies and delivery_company_drivers, zero users with the
-- DELIVERY_COMPANY role, zero EXTERNAL_COMPANY shipments, zero
-- DELIVERY_COMPANY dispute parties and zero DELIVERY_COMPANY_* audit rows).
--
-- CHECK constraints on delivery_vehicles and shipment_assignments are dropped
-- and recreated without company_id, so both tables require a courier target.
-- The audit trail and all supported driver records are untouched.

-- ---------------------------------------------------------------------------
-- 1. Drop the driver-link table and detach every company_id column from
--    delivery_companies, then drop the company table itself.
-- ---------------------------------------------------------------------------
DROP TABLE "public"."delivery_company_drivers";

ALTER TABLE "public"."shipment_assignments" DROP CONSTRAINT "shipment_assignments_target_required";
ALTER TABLE "public"."delivery_vehicles" DROP CONSTRAINT "delivery_vehicles_owner_required";

ALTER TABLE "public"."courier_documents" DROP COLUMN "company_id";
ALTER TABLE "public"."delivery_vehicles" DROP COLUMN "company_id";
ALTER TABLE "public"."shipment_assignments" DROP COLUMN "company_id";

DROP TABLE "public"."delivery_companies";

-- ---------------------------------------------------------------------------
-- 2. Rewrite the owner/target CHECK constraints without company_id.
-- ---------------------------------------------------------------------------
ALTER TABLE "public"."shipment_assignments"
  ADD CONSTRAINT "shipment_assignments_target_required"
  CHECK ("courier_id" IS NOT NULL);

ALTER TABLE "public"."delivery_vehicles"
  ADD CONSTRAINT "delivery_vehicles_owner_required"
  CHECK ("courier_id" IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 3. Remove the company self-review function and simplify the shared document
--    review guard so it no longer reads delivery_companies.
-- ---------------------------------------------------------------------------
DROP FUNCTION "public"."delivery_company_review_guard"();

CREATE OR REPLACE FUNCTION "public"."delivery_document_review_guard"()
RETURNS trigger AS $$
DECLARE
  owner_user_id uuid;
BEGIN
  IF NEW."reviewed_by_id" IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW."courier_application_id" IS NOT NULL THEN
    SELECT cp."user_id" INTO owner_user_id
    FROM "courier_applications" ca
    JOIN "courier_profiles" cp ON cp."id" = ca."courier_id"
    WHERE ca."id" = NEW."courier_application_id";
  END IF;

  IF owner_user_id IS NOT NULL AND owner_user_id = NEW."reviewed_by_id" THEN
    RAISE EXCEPTION 'delivery_self_review_forbidden'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Remove the company-only enum members by rebuilding each enum type.
--    Label order matches the existing database enum order minus the retired
--    labels.
-- ---------------------------------------------------------------------------
DROP TYPE "public"."CompanyDriverStatus";

ALTER TYPE "public"."DeliveryProviderType" RENAME TO "DeliveryProviderType_old";
CREATE TYPE "public"."DeliveryProviderType" AS ENUM ('SUPPLYHUB_COURIER', 'SELLER');
ALTER TABLE "public"."shipments" ALTER COLUMN "providerType" DROP DEFAULT;
ALTER TABLE "public"."shipments"
  ALTER COLUMN "providerType" TYPE "public"."DeliveryProviderType"
  USING ("providerType"::text::"public"."DeliveryProviderType");
ALTER TABLE "public"."shipments"
  ALTER COLUMN "providerType" SET DEFAULT 'SUPPLYHUB_COURIER'::"public"."DeliveryProviderType";
DROP TYPE "public"."DeliveryProviderType_old";

ALTER TYPE "public"."DeliveryDisputeParty" RENAME TO "DeliveryDisputeParty_old";
CREATE TYPE "public"."DeliveryDisputeParty" AS ENUM ('BUYER', 'SELLER', 'COURIER', 'PLATFORM');
ALTER TABLE "public"."delivery_disputes"
  ALTER COLUMN "party" TYPE "public"."DeliveryDisputeParty"
  USING ("party"::text::"public"."DeliveryDisputeParty");
DROP TYPE "public"."DeliveryDisputeParty_old";

ALTER TYPE "public"."UserRole" RENAME TO "UserRole_old";
CREATE TYPE "public"."UserRole" AS ENUM ('CUSTOMER', 'VENDOR', 'ADMIN', 'COURIER');
ALTER TABLE "public"."users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "public"."users"
  ALTER COLUMN "role" TYPE "public"."UserRole"
  USING ("role"::text::"public"."UserRole");
ALTER TABLE "public"."users"
  ALTER COLUMN "role" SET DEFAULT 'CUSTOMER'::"public"."UserRole";
ALTER TABLE "public"."shipment_status_history"
  ALTER COLUMN "actor_role" TYPE "public"."UserRole"
  USING ("actor_role"::text::"public"."UserRole");
DROP TYPE "public"."UserRole_old";

ALTER TYPE "public"."AuditAction" RENAME TO "AuditAction_old";
CREATE TYPE "public"."AuditAction" AS ENUM ('VENDOR_APPLICATION_SUBMITTED', 'VENDOR_APPROVED', 'VENDOR_REJECTED', 'PRODUCT_CREATED', 'PRODUCT_SUBMITTED', 'PRODUCT_PUBLISHED', 'PRODUCT_REJECTED', 'PRODUCT_ARCHIVED', 'PRODUCT_FEATURED', 'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'CATEGORY_ARCHIVED', 'ORDER_PLACED', 'ORDER_CANCELLED', 'ORDER_EXPIRED', 'PAYMENT_INITIATED', 'PAYMENT_SUCCEEDED', 'PAYMENT_FAILED', 'PAYMENT_MISMATCH', 'PAYMENT_REFUNDED', 'PAYOUT_CREATED', 'PAYOUT_PAID', 'PAYOUT_RECONCILED', 'USER_SUSPENDED', 'USER_REACTIVATED', 'ORDER_STATUS_UPDATED', 'USER_UPDATED', 'USER_DELETED', 'VENDOR_APPEAL_SUBMITTED', 'VENDOR_APPEAL_REVIEWED', 'COURIER_APPLICATION_SUBMITTED', 'COURIER_APPLICATION_REVIEW_STARTED', 'COURIER_APPROVED', 'COURIER_REJECTED', 'COURIER_RESUBMISSION_REQUESTED', 'COURIER_SUSPENDED', 'COURIER_DEACTIVATED', 'COURIER_DOCUMENT_UPLOADED', 'COURIER_DOCUMENT_REVIEWED', 'SHIPMENT_CREATED', 'SHIPMENT_READY_FOR_PICKUP', 'SHIPMENT_ASSIGNED', 'SHIPMENT_REASSIGNED', 'SHIPMENT_ASSIGNMENT_ACCEPTED', 'SHIPMENT_ASSIGNMENT_DECLINED', 'SHIPMENT_STATUS_UPDATED', 'SHIPMENT_ATTEMPT_FAILED', 'SHIPMENT_RETRY_SCHEDULED', 'SHIPMENT_DELIVERED', 'SHIPMENT_FAILED', 'SHIPMENT_RETURNED', 'SHIPMENT_CANCELLED', 'DELIVERY_PROOF_RECORDED', 'DELIVERY_PRICING_UPDATED', 'DELIVERY_ZONE_UPDATED', 'COURIER_EARNING_CREATED', 'COURIER_EARNING_REVERSED', 'COURIER_PAYOUT_REQUESTED', 'COURIER_PAYOUT_APPROVED', 'COURIER_PAYOUT_PAID', 'COURIER_PAYOUT_FAILED', 'COURIER_PAYOUT_RECONCILED', 'DELIVERY_DISPUTE_OPENED', 'DELIVERY_DISPUTE_RESOLVED', 'VENDOR_DOCUMENT_SUBMITTED', 'VENDOR_DOCUMENT_REVIEWED', 'VENDOR_RESUBMISSION_REQUESTED', 'COURIER_INVITATION_CREATED', 'COURIER_INVITATION_ACCEPTED', 'COURIER_INVITATION_REVOKED', 'COURIER_ASSOCIATION_REMOVED', 'DELIVERY_FEE_RECORDED', 'DELIVERY_FEE_CONFIRMED', 'COURIER_ACCOUNT_CREATED', 'COURIER_ACCOUNT_ACTIVATED', 'COURIER_ACCOUNT_CANCELLED', 'COURIER_ACTIVATION_RESENT', 'SHIPMENT_PICKUP_CONFIRMED');
ALTER TABLE "public"."audit_logs"
  ALTER COLUMN "action" TYPE "public"."AuditAction"
  USING ("action"::text::"public"."AuditAction");
DROP TYPE "public"."AuditAction_old";
