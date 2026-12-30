ALTER TABLE "transactions" ADD COLUMN "budget_month" text;--> statement-breakpoint
CREATE INDEX "idx_transactions_budget_month" ON "transactions" USING btree ("user_id","budget_month");