-- Seller-created delivery person accounts, part 2: the association row and its wiring.
--
-- Additive only. The obsolete invitation mechanics (email / token_hash / expires_at /
-- invited_at, the INVITED and REVOKED enum labels, and the two December test rows that carry
-- them) are removed by a separate, destructive cleanup migration that is presented for
-- approval before it is applied.

-- The activation token lives in `account_tokens` (purpose DRIVER_ACTIVATION) keyed to the
-- driver's user row, so the link row no longer carries invitation-token mechanics.
ALTER TABLE "courier_vendor_links" ALTER COLUMN "email" DROP NOT NULL;

-- A seller-created account starts life awaiting activation, not "invited".
ALTER TABLE "courier_vendor_links" ALTER COLUMN "status" SET DEFAULT 'PENDING_ACTIVATION';

-- Who created the association is a permanent record ("which Seller created each driver").
-- Renamed out of invitation vocabulary; the FK follows the column automatically, only its
-- name is adjusted.
ALTER TABLE "courier_vendor_links" RENAME COLUMN "invited_by_id" TO "created_by_id";
ALTER TABLE "courier_vendor_links" RENAME CONSTRAINT "courier_vendor_links_invited_by_id_fkey" TO "courier_vendor_links_created_by_id_fkey";

-- The driver's own confirmation of the identity details the seller entered.
ALTER TABLE "courier_profiles" ADD COLUMN "identity_confirmed_at" TIMESTAMPTZ(6);
