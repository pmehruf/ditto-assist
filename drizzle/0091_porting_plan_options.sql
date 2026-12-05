-- Porting Assist: manageable plan-name lists (Current Policy / Porting Plan).
-- Names only; they never switch on plan-specific calculation rules.
-- New table only — no existing table or data is touched.
CREATE TABLE IF NOT EXISTS "porting_plan_options" (
  "id" serial PRIMARY KEY NOT NULL,
  "list_type" text NOT NULL,
  "name" text NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" text,
  CONSTRAINT "porting_plan_options_list_type_check" CHECK ("list_type" in ('current', 'porting'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "porting_plan_options_list_name_unique" ON "porting_plan_options" ("list_type", lower("name"));
--> statement-breakpoint
-- Starting lists (editable in the app afterwards).
INSERT INTO "porting_plan_options" ("list_type", "name", "sort_order", "updated_by") VALUES
  ('porting', 'HDFC ERGO Optima Secure', 10, 'migration-0091'),
  ('porting', 'Care Supreme', 20, 'migration-0091'),
  ('current', 'Aditya Birla Activ One', 10, 'migration-0091'),
  ('current', 'Aditya Birla Activ Fit', 20, 'migration-0091'),
  ('current', 'Care Supreme', 30, 'migration-0091'),
  ('current', 'Care Ultimate', 40, 'migration-0091'),
  ('current', 'HDFC ERGO Optima Secure', 50, 'migration-0091'),
  ('current', 'Niva Bupa Aspire', 60, 'migration-0091'),
  ('current', 'Niva Bupa ReAssure 2.0', 70, 'migration-0091')
ON CONFLICT DO NOTHING;
