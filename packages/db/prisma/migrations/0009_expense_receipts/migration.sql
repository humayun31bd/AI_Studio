-- Expense receipts, reviewer note, paid timestamp
ALTER TABLE "expenses" ADD COLUMN "receipts" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "note" TEXT,
ADD COLUMN "paid_at" TIMESTAMP(3);

UPDATE "expenses" SET "paid_at" = "updated_at" WHERE "status" = 'paid';
