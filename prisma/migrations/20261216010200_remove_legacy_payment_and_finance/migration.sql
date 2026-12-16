-- Remove the legacy payment and seller-finance database structures.
--
-- Local clone pre-migration census (2026-12-16): payments, payment_events, refunds,
-- commission_ledger and payouts held 0 rows; commission_rules held 1 configuration row; orders
-- and vendor_orders held 0 rows. A Local backup was verified before applying this migration.
-- Unrelated tables are untouched. AuditAction keeps its historical payment/payout labels because
-- audit_logs holds payment and payout audit rows; those rows are preserved as audit history.
-- OrderStatus keeps its legacy values (AWAITING_PAYMENT, PAID, EXPIRED) for historical rows.

-- Drop dependent finance/payment tables before the types and columns they reference.
DROP TABLE "public"."commission_ledger";
DROP TABLE "public"."payouts";
DROP TABLE "public"."commission_rules";
DROP TABLE "public"."refunds";
DROP TABLE "public"."payments";
DROP TABLE "public"."payment_events";

-- Remove payment-reservation columns and index from orders.
DROP INDEX IF EXISTS "public"."orders_status_reservation_expires_at_idx";
ALTER TABLE "public"."orders" DROP COLUMN "reservation_expires_at";
ALTER TABLE "public"."orders" DROP COLUMN "paid_at";

-- Drop enums that only served the removed payment and finance tables.
DROP TYPE "public"."CommissionEntryType";
DROP TYPE "public"."PayoutStatus";
DROP TYPE "public"."PaymentEventOutcome";
DROP TYPE "public"."PaymentProvider";
DROP TYPE "public"."PaymentStatus";
DROP TYPE "public"."RefundStatus";
DROP TYPE "public"."CourierEarningStatus";
DROP TYPE "public"."CourierPayoutStatus";
