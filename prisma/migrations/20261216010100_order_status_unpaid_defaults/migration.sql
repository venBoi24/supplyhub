-- No-online-payment checkout status, part 2: new orders and vendor orders start UNPAID.
--
-- Existing rows (if any) keep their recorded status. Legacy statuses remain declared in the enum
-- so historical rows and the transition rules that explain them stay readable.

ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'UNPAID';
ALTER TABLE "vendor_orders" ALTER COLUMN "status" SET DEFAULT 'UNPAID';
