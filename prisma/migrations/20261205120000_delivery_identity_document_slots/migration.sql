-- Identity verification slots for manual courier review.
-- Additive only: no table, column, index or data change, so every existing
-- courier_documents row keeps its current type and status.

-- AlterEnum
ALTER TYPE "DeliveryDocumentType" ADD VALUE IF NOT EXISTS 'NATIONAL_ID_FRONT';
ALTER TYPE "DeliveryDocumentType" ADD VALUE IF NOT EXISTS 'NATIONAL_ID_BACK';
ALTER TYPE "DeliveryDocumentType" ADD VALUE IF NOT EXISTS 'SELFIE';
