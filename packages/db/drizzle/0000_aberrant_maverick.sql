CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"avatar_url" text,
	"google_id" text,
	"auth_provider" text DEFAULT 'local' NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"preferences" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_google_id_unique" UNIQUE("google_id")
);
--> statement-breakpoint
CREATE TABLE "plaid_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"access_token_encrypted" text NOT NULL,
	"institution_id" text NOT NULL,
	"institution_name" text NOT NULL,
	"cursor" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plaid_items_item_id_unique" UNIQUE("item_id")
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"plaid_item_id" uuid NOT NULL,
	"plaid_account_id" text NOT NULL,
	"name" text NOT NULL,
	"official_name" text,
	"mask" text,
	"type" text NOT NULL,
	"subtype" text,
	"current_balance" double precision DEFAULT 0 NOT NULL,
	"available_balance" double precision,
	"credit_limit" double precision,
	"iso_currency_code" text DEFAULT 'USD' NOT NULL,
	"institution_name" text NOT NULL,
	"institution_logo" text,
	"institution_color" text,
	"is_hidden" boolean DEFAULT false NOT NULL,
	"last_synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_plaid_account_id_unique" UNIQUE("plaid_account_id")
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"plaid_transaction_id" text,
	"amount" double precision NOT NULL,
	"iso_currency_code" text DEFAULT 'USD' NOT NULL,
	"date" date NOT NULL,
	"datetime" timestamp with time zone,
	"name" text NOT NULL,
	"merchant_name" text,
	"category" text DEFAULT 'Uncategorized' NOT NULL,
	"sub_category" text,
	"pending" boolean DEFAULT false NOT NULL,
	"exclude_from_budget" boolean DEFAULT false NOT NULL,
	"goal_id" uuid,
	"goal_budget_item_id" uuid,
	"notes" text,
	"tags" jsonb DEFAULT '[]'::jsonb,
	"logo_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_plaid_transaction_id_unique" UNIQUE("plaid_transaction_id")
);
--> statement-breakpoint
CREATE TABLE "security_holdings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"security_id" text NOT NULL,
	"ticker_symbol" text NOT NULL,
	"name" text NOT NULL,
	"quantity" double precision NOT NULL,
	"cost_basis" double precision,
	"institution_price" double precision NOT NULL,
	"institution_value" double precision NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"last_updated" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"time" timestamp with time zone NOT NULL,
	"ticker" text NOT NULL,
	"price" double precision NOT NULL,
	"source" text DEFAULT 'polygon' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_widgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"widgets" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_widgets_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"resource_id" uuid,
	"ip_address" text,
	"user_agent" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"name" varchar(100) NOT NULL,
	"group" varchar(100) DEFAULT 'General' NOT NULL,
	"color" varchar(50) DEFAULT '#6366f1' NOT NULL,
	"icon" varchar(50) DEFAULT 'tag',
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"merchant_name" text,
	"transaction_name" text,
	"category" text NOT NULL,
	"sub_category" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transaction_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"match_field" text DEFAULT 'any' NOT NULL,
	"match_value" text NOT NULL,
	"assign_category" text,
	"exclude_from_budget" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_category_exclusions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"month" text NOT NULL,
	"category" text NOT NULL,
	"sub_category" text,
	"type" text DEFAULT 'expense' NOT NULL,
	"budgeted_amount" double precision DEFAULT 0 NOT NULL,
	"rollover_enabled" boolean DEFAULT false NOT NULL,
	"sinking_fund_target" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "portfolio_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"date" text NOT NULL,
	"balance" double precision NOT NULL,
	"source" text DEFAULT 'plaid' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"push_enabled" boolean DEFAULT true NOT NULL,
	"in_app_enabled" boolean DEFAULT true NOT NULL,
	"email_address" text,
	"account_disconnected" boolean DEFAULT true NOT NULL,
	"account_disconnected_email" boolean DEFAULT true NOT NULL,
	"account_disconnected_push" boolean DEFAULT true NOT NULL,
	"deposit_alert" boolean DEFAULT true NOT NULL,
	"deposit_alert_email" boolean DEFAULT true NOT NULL,
	"deposit_alert_push" boolean DEFAULT true NOT NULL,
	"deposit_min_amount" numeric(12, 2) DEFAULT '500.00' NOT NULL,
	"expense_alert" boolean DEFAULT true NOT NULL,
	"expense_alert_email" boolean DEFAULT true NOT NULL,
	"expense_alert_push" boolean DEFAULT true NOT NULL,
	"expense_min_amount" numeric(12, 2) DEFAULT '500.00' NOT NULL,
	"budget_exceeded" boolean DEFAULT true NOT NULL,
	"budget_exceeded_email" boolean DEFAULT true NOT NULL,
	"budget_exceeded_push" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_preferences_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" varchar(64) NOT NULL,
	"title" varchar(255) NOT NULL,
	"message" text NOT NULL,
	"metadata" jsonb,
	"is_read" boolean DEFAULT false NOT NULL,
	"is_dismissed" boolean DEFAULT false NOT NULL,
	"channel" varchar(32) DEFAULT 'in_app' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"platform" varchar(32) NOT NULL,
	"token" text NOT NULL,
	"endpoint" text,
	"p256dh" text,
	"auth" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investment_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"plaid_investment_transaction_id" text,
	"security_id" text,
	"date" text NOT NULL,
	"name" text NOT NULL,
	"quantity" double precision DEFAULT 0 NOT NULL,
	"price" double precision DEFAULT 0 NOT NULL,
	"amount" double precision DEFAULT 0 NOT NULL,
	"fees" double precision DEFAULT 0,
	"type" text NOT NULL,
	"subtype" text,
	"currency" text DEFAULT 'USD' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "investment_transactions_plaid_investment_transaction_id_unique" UNIQUE("plaid_investment_transaction_id")
);
--> statement-breakpoint
CREATE TABLE "institution_unlink_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"institution_id" text NOT NULL,
	"institution_name" text NOT NULL,
	"unlinked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "manual_recurring_streams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"flow_type" text NOT NULL,
	"merchant_name" text NOT NULL,
	"description" text,
	"category" text,
	"frequency" text DEFAULT 'MONTHLY' NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"last_date" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plaid_recurring_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"payload_json" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_plaid_recurring_cache_user_item" UNIQUE("user_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "recurring_stream_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"stream_id" text NOT NULL,
	"merchant_name" text,
	"category" text,
	"frequency" text,
	"expected_amount" numeric(14, 2),
	"expected_day" integer,
	"confirmed" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_recurring_overrides_user_stream" UNIQUE("user_id","stream_id")
);
--> statement-breakpoint
CREATE TABLE "user_recurring_exclusions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"stream_id" text NOT NULL,
	"merchant_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_user_recurring_exclusions_user_stream" UNIQUE("user_id","stream_id")
);
--> statement-breakpoint
CREATE TABLE "goal_budget_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"goal_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"planned_amount" double precision DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text DEFAULT 'savings' NOT NULL,
	"icon" text DEFAULT 'target' NOT NULL,
	"color" text DEFAULT '#a855f7' NOT NULL,
	"target_amount" double precision NOT NULL,
	"target_date" date,
	"monthly_contribution" double precision,
	"funding_mode" text DEFAULT 'manual' NOT NULL,
	"linked_account_id" uuid,
	"account_allocation_percent" double precision DEFAULT 100 NOT NULL,
	"linked_budget_category" text,
	"manual_amount" double precision DEFAULT 0 NOT NULL,
	"trip_start_date" date,
	"trip_end_date" date,
	"trip_currency" text,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plaid_items" ADD CONSTRAINT "plaid_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_plaid_item_id_plaid_items_id_fk" FOREIGN KEY ("plaid_item_id") REFERENCES "public"."plaid_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_goal_budget_item_id_goal_budget_items_id_fk" FOREIGN KEY ("goal_budget_item_id") REFERENCES "public"."goal_budget_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_holdings" ADD CONSTRAINT "security_holdings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_holdings" ADD CONSTRAINT "security_holdings_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_widgets" ADD CONSTRAINT "user_widgets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_rules" ADD CONSTRAINT "category_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction_rules" ADD CONSTRAINT "transaction_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_category_exclusions" ADD CONSTRAINT "user_category_exclusions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_category_exclusions" ADD CONSTRAINT "user_category_exclusions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_budgets" ADD CONSTRAINT "category_budgets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_snapshots" ADD CONSTRAINT "portfolio_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_snapshots" ADD CONSTRAINT "portfolio_snapshots_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institution_unlink_history" ADD CONSTRAINT "institution_unlink_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_recurring_streams" ADD CONSTRAINT "manual_recurring_streams_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plaid_recurring_cache" ADD CONSTRAINT "plaid_recurring_cache_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_stream_overrides" ADD CONSTRAINT "recurring_stream_overrides_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_recurring_exclusions" ADD CONSTRAINT "user_recurring_exclusions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_budget_items" ADD CONSTRAINT "goal_budget_items_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_budget_items" ADD CONSTRAINT "goal_budget_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_linked_account_id_accounts_id_fk" FOREIGN KEY ("linked_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_accounts_user_hidden" ON "accounts" USING btree ("user_id","is_hidden");--> statement-breakpoint
CREATE INDEX "idx_accounts_user_type" ON "accounts" USING btree ("user_id","type");--> statement-breakpoint
CREATE INDEX "idx_transactions_user_date" ON "transactions" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_transactions_account_date" ON "transactions" USING btree ("account_id","date");--> statement-breakpoint
CREATE INDEX "idx_transactions_category" ON "transactions" USING btree ("user_id","category");--> statement-breakpoint
CREATE INDEX "idx_transactions_goal" ON "transactions" USING btree ("user_id","goal_id");--> statement-breakpoint
CREATE INDEX "idx_security_holdings_user" ON "security_holdings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_security_holdings_account" ON "security_holdings" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_security_holdings_acc_sec" ON "security_holdings" USING btree ("account_id","security_id");--> statement-breakpoint
CREATE INDEX "idx_price_snapshots_ticker_time" ON "price_snapshots" USING btree ("ticker","time");--> statement-breakpoint
CREATE INDEX "idx_categories_user_id" ON "categories" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_categories_name" ON "categories" USING btree ("name");--> statement-breakpoint
CREATE INDEX "idx_category_rules_user" ON "category_rules" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_category_rules_merchant" ON "category_rules" USING btree ("user_id","merchant_name");--> statement-breakpoint
CREATE INDEX "idx_category_rules_tx_name" ON "category_rules" USING btree ("user_id","transaction_name");--> statement-breakpoint
CREATE INDEX "idx_transaction_rules_user" ON "transaction_rules" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_user_cat_exclusions_user" ON "user_category_exclusions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_user_cat_exclusions_unique" ON "user_category_exclusions" USING btree ("user_id","category_id");--> statement-breakpoint
CREATE INDEX "idx_cat_budgets_user_month" ON "category_budgets" USING btree ("user_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_cat_budget_user_month_cat" ON "category_budgets" USING btree ("user_id","month","category","type");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_portfolio_snapshots_acc_date" ON "portfolio_snapshots" USING btree ("account_id","date");--> statement-breakpoint
CREATE INDEX "idx_portfolio_snapshots_user_date" ON "portfolio_snapshots" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_notifications_user_dismissed_created" ON "notifications" USING btree ("user_id","is_dismissed","created_at");--> statement-breakpoint
CREATE INDEX "idx_invest_tx_user" ON "investment_transactions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_invest_tx_account" ON "investment_transactions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "idx_invest_tx_date" ON "investment_transactions" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_unlink_user_inst_time" ON "institution_unlink_history" USING btree ("user_id","institution_id","unlinked_at");--> statement-breakpoint
CREATE INDEX "idx_manual_recurring_streams_user" ON "manual_recurring_streams" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_plaid_recurring_cache_user" ON "plaid_recurring_cache" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_recurring_overrides_user" ON "recurring_stream_overrides" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_user_recurring_exclusions_user" ON "user_recurring_exclusions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_goal_budget_items_goal" ON "goal_budget_items" USING btree ("goal_id");--> statement-breakpoint
CREATE INDEX "idx_goals_user" ON "goals" USING btree ("user_id");