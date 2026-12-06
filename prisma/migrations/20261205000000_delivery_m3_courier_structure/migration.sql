-- Delivery M3: structured courier registration data.
--
-- REVIEW ONLY. This migration has NOT been executed against any database.
-- It depends on delivery M1 (courier_profiles, delivery_vehicles) and must be
-- applied after M1 and M2, in that order.
--
-- Purpose: the public courier application collects values that previously had
-- nowhere structured to go, so they were folded into the free-form
-- experience_note column. Admin review cannot filter or verify a note, so each
-- value now gets its own column. Nothing here removes or rewrites experience_note.

-- ---------------------------------------------------------------------------
-- 1. Courier profile: identity, licence, emergency contact, availability.
--    All nullable: existing and pending applications stay valid, and an
--    applicant may legitimately not hold a licence for a bicycle or foot courier.
-- ---------------------------------------------------------------------------
ALTER TABLE "courier_profiles" ADD COLUMN "emergency_contact_name" VARCHAR(160);
ALTER TABLE "courier_profiles" ADD COLUMN "emergency_contact_phone" VARCHAR(20);
ALTER TABLE "courier_profiles" ADD COLUMN "national_id_number" VARCHAR(40);
ALTER TABLE "courier_profiles" ADD COLUMN "licence_number" VARCHAR(40);
ALTER TABLE "courier_profiles" ADD COLUMN "licence_class" VARCHAR(24);
ALTER TABLE "courier_profiles" ADD COLUMN "availability_preference" VARCHAR(120);

-- ---------------------------------------------------------------------------
-- 2. Service areas: one row per region (+ optional district) a courier covers.
--    A courier's home region+district stays on courier_profiles; this table
--    holds the additional areas they are willing to work in, which assignment
--    eligibility can then match without string parsing.
-- ---------------------------------------------------------------------------
CREATE TABLE "courier_service_areas" (
    "id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "region" VARCHAR(80) NOT NULL,
    "district" VARCHAR(80),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courier_service_areas_pkey" PRIMARY KEY ("id")
);

-- NOTE: "district" is nullable, and PostgreSQL treats NULLs as distinct in a
-- unique index, so a region-wide row (district NULL) is not deduplicated by the
-- database. createCourierAccount and updateCourierServiceAreasAction delete and
-- reinsert the courier's rows in one transaction, which keeps the set correct.
CREATE UNIQUE INDEX "courier_service_areas_courier_id_region_district_key" ON "courier_service_areas"("courier_id", "region", "district");
CREATE INDEX "courier_service_areas_region_district_idx" ON "courier_service_areas"("region", "district");

ALTER TABLE "courier_service_areas" ADD CONSTRAINT "courier_service_areas_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. Vehicle capacity, needed by weight-based pricing (M5) and by assignment
--    eligibility. Nullable: a bicycle courier has no rated payload on file.
-- ---------------------------------------------------------------------------
ALTER TABLE "delivery_vehicles" ADD COLUMN "capacity_kg" DECIMAL(10,2);
