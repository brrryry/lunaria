ALTER TABLE "accounts" ALTER COLUMN "plaid_item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "is_manual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "is_manual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "parent_transaction_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "is_split_parent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_transactions_parent" ON "transactions" USING btree ("user_id","parent_transaction_id");