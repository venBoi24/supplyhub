-- Delivery M2: database-level guardrails for the M1 delivery core.
--
-- REVIEW ONLY. This migration has NOT been executed against any database.
-- The production migration history is still unreconciled (see
-- docs/delivery/IMPLEMENTATION_PREPARATION.md) and must be repaired, with a
-- verified backup/PITR restore point, before either M1 or M2 is applied.
--
-- These constraints are additive and defensive: application code already
-- enforces the same rules, but races and future code paths must not be able to
-- break courier exclusivity, dual assignment, or self-approval.

-- ---------------------------------------------------------------------------
-- 1. One active assignment per shipment.
--    A shipment may accumulate historical (inactive) assignment rows for
--    declines, expiries and reassignments, but only one may be active at a
--    time. Conditional writes in assignments.ts already implement this; the
--    partial unique index closes the remaining race window.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX "shipment_assignments_one_active_per_shipment"
  ON "shipment_assignments" ("shipment_id")
  WHERE "is_active" = true;

-- ---------------------------------------------------------------------------
-- 2. Assignment must target a courier, a company, or both (a company offer
--    that has been handed to a company driver carries both ids).
-- ---------------------------------------------------------------------------
ALTER TABLE "shipment_assignments"
  ADD CONSTRAINT "shipment_assignments_target_required"
  CHECK ("courier_id" IS NOT NULL OR "company_id" IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 3. Vehicle ownership: a vehicle belongs to a company or to a courier.
-- ---------------------------------------------------------------------------
ALTER TABLE "delivery_vehicles"
  ADD CONSTRAINT "delivery_vehicles_owner_required"
  CHECK ("company_id" IS NOT NULL OR "courier_id" IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 4. Non-negative money and quantities.
-- ---------------------------------------------------------------------------
ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_delivery_fee_non_negative"
  CHECK ("delivery_fee" >= 0);

ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_package_count_positive"
  CHECK ("package_count" >= 1);

ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_weight_grams_non_negative"
  CHECK ("weight_grams" IS NULL OR "weight_grams" >= 0);

ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_failure_count_non_negative"
  CHECK ("failure_count" >= 0);

ALTER TABLE "courier_documents"
  ADD CONSTRAINT "courier_documents_byte_size_positive"
  CHECK ("byte_size" > 0);

-- ---------------------------------------------------------------------------
-- 5. OTP attempt accounting can never go negative, and a deliverable proof
--    attempt is always >= 1.
-- ---------------------------------------------------------------------------
ALTER TABLE "delivery_proofs"
  ADD CONSTRAINT "delivery_proofs_otp_attempts_non_negative"
  CHECK ("otp_attempts" >= 0);

ALTER TABLE "delivery_proofs"
  ADD CONSTRAINT "delivery_proofs_attempt_positive"
  CHECK ("attempt" >= 1);

-- ---------------------------------------------------------------------------
-- 6. Self-approval guards.
--    Application code rejects self-review, but a role mistake or a direct SQL
--    path must not be able to approve the reviewer's own account.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "delivery_courier_application_review_guard"()
RETURNS trigger AS $$
DECLARE
  owner_user_id uuid;
BEGIN
  IF NEW."reviewed_by_id" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT "user_id" INTO owner_user_id
  FROM "courier_profiles"
  WHERE "id" = NEW."courier_id";

  IF owner_user_id IS NOT NULL AND owner_user_id = NEW."reviewed_by_id" THEN
    RAISE EXCEPTION 'delivery_self_review_forbidden'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "courier_applications_no_self_review"
  BEFORE INSERT OR UPDATE OF "reviewed_by_id", "status"
  ON "courier_applications"
  FOR EACH ROW
  EXECUTE FUNCTION "delivery_courier_application_review_guard"();

CREATE OR REPLACE FUNCTION "delivery_company_review_guard"()
RETURNS trigger AS $$
BEGIN
  IF NEW."reviewed_by_id" IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW."user_id" = NEW."reviewed_by_id" THEN
    RAISE EXCEPTION 'delivery_self_review_forbidden'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "delivery_companies_no_self_review"
  BEFORE INSERT OR UPDATE OF "reviewed_by_id", "status"
  ON "delivery_companies"
  FOR EACH ROW
  EXECUTE FUNCTION "delivery_company_review_guard"();

CREATE OR REPLACE FUNCTION "delivery_document_review_guard"()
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
  ELSIF NEW."company_id" IS NOT NULL THEN
    SELECT dc."user_id" INTO owner_user_id
    FROM "delivery_companies" dc
    WHERE dc."id" = NEW."company_id";
  END IF;

  IF owner_user_id IS NOT NULL AND owner_user_id = NEW."reviewed_by_id" THEN
    RAISE EXCEPTION 'delivery_self_review_forbidden'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "courier_documents_no_self_review"
  BEFORE INSERT OR UPDATE OF "reviewed_by_id", "status"
  ON "courier_documents"
  FOR EACH ROW
  EXECUTE FUNCTION "delivery_document_review_guard"();
