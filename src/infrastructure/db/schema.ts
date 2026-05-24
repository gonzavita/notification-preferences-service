import {
  boolean,
  index,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Default preferences seeded into the system. Each (notification_type, channel)
 * pair has a baseline `enabled` flag that applies to any user without an
 * explicit override.
 */
export const defaultPreferences = pgTable(
  "default_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notificationType: text("notification_type").notNull(),
    channel: text("channel").notNull(),
    enabled: boolean("enabled").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex("default_preferences_type_channel_uniq").on(
      t.notificationType,
      t.channel,
    ),
  }),
);

/**
 * Per-user overrides. Absence of a row means "use the default".
 * PK on (user_id, notification_type, channel) gives us natural upsert keys and
 * makes change operations idempotent at the DB level.
 */
export const userPreferences = pgTable(
  "user_preferences",
  {
    userId: text("user_id").notNull(),
    notificationType: text("notification_type").notNull(),
    channel: text("channel").notNull(),
    enabled: boolean("enabled").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.notificationType, t.channel] }),
    byUser: index("user_preferences_user_idx").on(t.userId),
  }),
);

/**
 * One quiet-hours window per user. Stored as wall-clock times in the user's
 * IANA timezone; the evaluation engine does the timezone-aware comparison.
 * Wrap-around (e.g. 22:00 → 08:00) is supported by interpreting end<=start as
 * crossing midnight.
 */
export const userQuietHours = pgTable("user_quiet_hours", {
  userId: text("user_id").primaryKey(),
  startTime: time("start_time", { withTimezone: false }).notNull(),
  endTime: time("end_time", { withTimezone: false }).notNull(),
  timezone: text("timezone").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Global policies. Any of (notification_type, channel, region) may be NULL
 * meaning "any". `action='deny'` always wins over user/default preferences.
 * `action='allow'` policies act as explicit carve-outs.
 */
export const globalPolicies = pgTable(
  "global_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notificationType: text("notification_type"),
    channel: text("channel"),
    region: text("region"),
    action: text("action").notNull(), // 'allow' | 'deny'
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    byMatch: index("global_policies_match_idx").on(
      t.notificationType,
      t.channel,
      t.region,
    ),
  }),
);

export type DbDefaultPreference = typeof defaultPreferences.$inferSelect;
export type DbUserPreference = typeof userPreferences.$inferSelect;
export type DbQuietHours = typeof userQuietHours.$inferSelect;
export type DbGlobalPolicy = typeof globalPolicies.$inferSelect;
