-- PREPARED, NOT YET APPLIED (authoring date 2026-12-13).
--
-- The verification step keeps its live-selfie slot; this nullable, additive column only
-- records that an applicant deliberately skipped the capture for now so the review page
-- can hand the application in and the administrator can see the gap. Every existing row
-- stays NULL ("not skipped"), so nothing about an existing application changes.

ALTER TABLE "courier_profiles" ADD COLUMN "verification_skipped_at" TIMESTAMPTZ(6);
