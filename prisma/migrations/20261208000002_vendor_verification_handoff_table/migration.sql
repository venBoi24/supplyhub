-- The desktop-to-phone handoff link for the seller's face capture.
--
-- NOT APPLIED, exactly like the two migrations before it. Applying any of the three is a write to
-- the live database and waits for the go-ahead; nothing in the application depends on this table
-- being present until a seller on a computer asks for the QR code.
--
-- Why a table of its own rather than a purpose on `account_tokens`:
--
-- 1. It has to name the vendor, not just the user. A handoff continues one specific verification
--    session, so the row is joined to `vendors` and a lookup can prove the link belongs to the
--    session it is being redeemed against instead of trusting whichever shop the caller owns now.
-- 2. It counts attempts. `account_tokens` has no such column, and a 64-character secret that can
--    be tried against a unique index an unlimited number of times is weaker than one that locks
--    after a handful of guesses.
-- 3. It must not be redeemable by an authentication path. A verification link and an e-mail
--    verification link live in different tables, so no future change to the sign-in code can make
--    one spend the other.
--
-- Only the SHA-256 of the token is stored, so this table is not a source of usable URLs, and no
-- personal data, document reference or credential is kept in it. `expires_at` retires a link nobody
-- scanned; `redeemed_at` makes it single-use.
--
-- Additive only: no existing table, column, index or row is altered. Dropping this one table
-- returns the database to exactly the shape it had before.

-- CreateTable
CREATE TABLE "vendor_verification_handoffs" (
    "id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "redeemed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_verification_handoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vendor_verification_handoffs_token_hash_key" ON "vendor_verification_handoffs"("token_hash");

-- CreateIndex
CREATE INDEX "vendor_verification_handoffs_vendor_id_idx" ON "vendor_verification_handoffs"("vendor_id");

-- CreateIndex
CREATE INDEX "vendor_verification_handoffs_expires_at_idx" ON "vendor_verification_handoffs"("expires_at");

-- AddForeignKey
ALTER TABLE "vendor_verification_handoffs" ADD CONSTRAINT "vendor_verification_handoffs_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_verification_handoffs" ADD CONSTRAINT "vendor_verification_handoffs_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
