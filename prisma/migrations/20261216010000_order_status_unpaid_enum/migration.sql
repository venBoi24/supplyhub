-- No-online-payment checkout status, part 1: enum addition only.
--
-- `ALTER TYPE ... ADD VALUE` commits with this migration, and Postgres refuses to use a value
-- added in the same transaction. The column defaults that name `UNPAID` therefore live in the
-- follow-up migration.

ALTER TYPE "OrderStatus" ADD VALUE 'UNPAID';
