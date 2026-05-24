CREATE TABLE IF NOT EXISTS "default_preferences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "notification_type" text NOT NULL,
  "channel" text NOT NULL,
  "enabled" boolean NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "default_preferences_type_channel_uniq" ON "default_preferences" ("notification_type","channel");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_preferences" (
  "user_id" text NOT NULL,
  "notification_type" text NOT NULL,
  "channel" text NOT NULL,
  "enabled" boolean NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_preferences_user_id_notification_type_channel_pk" PRIMARY KEY("user_id","notification_type","channel")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_preferences_user_idx" ON "user_preferences" ("user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_quiet_hours" (
  "user_id" text PRIMARY KEY NOT NULL,
  "start_time" time NOT NULL,
  "end_time" time NOT NULL,
  "timezone" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "global_policies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "notification_type" text,
  "channel" text,
  "region" text,
  "action" text NOT NULL,
  "description" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "global_policies_match_idx" ON "global_policies" ("notification_type","channel","region");
