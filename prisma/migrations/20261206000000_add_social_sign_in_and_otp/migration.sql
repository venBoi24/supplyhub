-- Google social sign-in and the mandatory emailed one-time code.
--
-- REVIEW ONLY. This migration has NOT been executed against any database.
-- It is additive: two new tables, no change to users, and every existing account
-- keeps signing in with its password exactly as before. Apply after
-- 20261205120000_delivery_identity_document_slots.
--
-- Purpose: a social identity needs somewhere to live that is not the users row
-- (one person can connect more than one provider), and a code that must expire,
-- be guessed at most five times, and work once needs its own row per round trip.
-- Nothing secret is stored: sign_in_otps keeps a per-row salt plus a SHA-256
-- digest of the code, never the code itself, and the columns are dropped by the
-- cascade when an account is removed.
-- CreateTable
CREATE TABLE "oauth_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_account_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sign_in_otps" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_account_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "intent_role" TEXT,
    "next_path" TEXT,
    "salt" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sign_in_otps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oauth_accounts_user_id_idx" ON "oauth_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_accounts_provider_provider_account_id_key" ON "oauth_accounts"("provider", "provider_account_id");

-- CreateIndex
CREATE INDEX "sign_in_otps_user_id_created_at_idx" ON "sign_in_otps"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "sign_in_otps_user_id_verified_at_idx" ON "sign_in_otps"("user_id", "verified_at");

-- CreateIndex
CREATE INDEX "sign_in_otps_expires_at_idx" ON "sign_in_otps"("expires_at");

-- AddForeignKey
ALTER TABLE "oauth_accounts" ADD CONSTRAINT "oauth_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sign_in_otps" ADD CONSTRAINT "sign_in_otps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
