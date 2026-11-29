-- CreateEnum
CREATE TYPE "VendorVerificationStatus" AS ENUM ('PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "vendors" ADD COLUMN "business_licence_key" TEXT;
ALTER TABLE "vendors" ADD COLUMN "nida_key" TEXT;
ALTER TABLE "vendors" ADD COLUMN "registration_cert_key" TEXT;
ALTER TABLE "vendors" ADD COLUMN "verification_status" "VendorVerificationStatus" NOT NULL DEFAULT 'PENDING';
ALTER TABLE "vendors" ADD COLUMN "verified_at" TIMESTAMPTZ(6);
