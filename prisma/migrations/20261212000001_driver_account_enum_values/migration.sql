-- Seller-created delivery person accounts, part 1: enum additions only.
--
-- `ALTER TYPE ... ADD VALUE` is committed with this migration, and Postgres refuses to *use* a
-- value added in the same transaction. Every column default and row that names the new values
-- therefore lives in the follow-up migration.

ALTER TYPE "AccountTokenPurpose" ADD VALUE 'DRIVER_ACTIVATION';

ALTER TYPE "CourierLinkStatus" ADD VALUE 'PENDING_ACTIVATION';
ALTER TYPE "CourierLinkStatus" ADD VALUE 'CANCELLED';

ALTER TYPE "AuditAction" ADD VALUE 'COURIER_ACCOUNT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_ACCOUNT_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_ACCOUNT_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'COURIER_ACTIVATION_RESENT';
