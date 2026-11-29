-- AlterTable
ALTER TABLE "vendors" ADD COLUMN "business_type" TEXT;
ALTER TABLE "vendors" ADD COLUMN "business_description" TEXT;
ALTER TABLE "vendors" ADD COLUMN "additional_info" TEXT;
ALTER TABLE "vendors" ADD COLUMN "intended_categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
