import { and, eq, sql } from "drizzle-orm";
import type { Database } from "../db/client.js";
import {
  defaultPreferences,
  userPreferences,
  userQuietHours,
} from "../db/schema.js";
import type {
  Channel,
  NotificationType,
  PreferenceEntry,
  QuietHours,
} from "../../domain/types.js";

export interface UserPreferenceRow {
  notificationType: NotificationType;
  channel: Channel;
  enabled: boolean;
}

export interface PreferencesRepository {
  listDefaults(): Promise<UserPreferenceRow[]>;
  listUserOverrides(userId: string): Promise<UserPreferenceRow[]>;
  getUserOverride(
    userId: string,
    type: NotificationType,
    channel: Channel,
  ): Promise<PreferenceEntry | null>;
  upsertUserPreference(
    userId: string,
    type: NotificationType,
    channel: Channel,
    enabled: boolean,
  ): Promise<{ changed: boolean }>;
  getQuietHours(userId: string): Promise<QuietHours | null>;
  upsertQuietHours(
    userId: string,
    quietHours: QuietHours,
  ): Promise<{ changed: boolean }>;
  clearQuietHours(userId: string): Promise<{ changed: boolean }>;
}

export function createPreferencesRepository(
  db: Database,
): PreferencesRepository {
  return {
    async listDefaults() {
      const rows = await db.select().from(defaultPreferences);
      return rows.map((r) => ({
        notificationType: r.notificationType as NotificationType,
        channel: r.channel as Channel,
        enabled: r.enabled,
      }));
    },

    async listUserOverrides(userId) {
      const rows = await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId));
      return rows.map((r) => ({
        notificationType: r.notificationType as NotificationType,
        channel: r.channel as Channel,
        enabled: r.enabled,
      }));
    },

    async getUserOverride(userId, type, channel) {
      const rows = await db
        .select()
        .from(userPreferences)
        .where(
          and(
            eq(userPreferences.userId, userId),
            eq(userPreferences.notificationType, type),
            eq(userPreferences.channel, channel),
          ),
        )
        .limit(1);
      const row = rows[0];
      if (!row) return null;
      return {
        notificationType: row.notificationType as NotificationType,
        channel: row.channel as Channel,
        enabled: row.enabled,
        source: "user",
      };
    },

    /**
     * Idempotent upsert. Reports `changed: true` only when the persisted state
     * actually differs from the prior state — repeated identical commands are
     * a no-op for both the DB row and downstream logs/metrics.
     */
    async upsertUserPreference(userId, type, channel, enabled) {
      const result = await db.execute<{ changed: boolean }>(sql`
        WITH prev AS (
          SELECT enabled AS prev_enabled
          FROM user_preferences
          WHERE user_id = ${userId}
            AND notification_type = ${type}
            AND channel = ${channel}
        ),
        upsert AS (
          INSERT INTO user_preferences (user_id, notification_type, channel, enabled, updated_at)
          VALUES (${userId}, ${type}, ${channel}, ${enabled}, now())
          ON CONFLICT (user_id, notification_type, channel)
          DO UPDATE SET
            enabled = EXCLUDED.enabled,
            updated_at = CASE
              WHEN user_preferences.enabled IS DISTINCT FROM EXCLUDED.enabled
                THEN now()
              ELSE user_preferences.updated_at
            END
          RETURNING 1
        )
        SELECT
          NOT EXISTS (SELECT 1 FROM prev WHERE prev_enabled = ${enabled})
          AS changed
        FROM upsert;
      `);
      const row = result.rows[0];
      return { changed: row?.changed ?? false };
    },

    async getQuietHours(userId) {
      const rows = await db
        .select()
        .from(userQuietHours)
        .where(eq(userQuietHours.userId, userId))
        .limit(1);
      const row = rows[0];
      if (!row) return null;
      return {
        startTime: normaliseTime(row.startTime),
        endTime: normaliseTime(row.endTime),
        timezone: row.timezone,
      };
    },

    async upsertQuietHours(userId, qh) {
      const result = await db.execute<{ changed: boolean }>(sql`
        WITH prev AS (
          SELECT start_time, end_time, timezone
          FROM user_quiet_hours
          WHERE user_id = ${userId}
        ),
        upsert AS (
          INSERT INTO user_quiet_hours (user_id, start_time, end_time, timezone, updated_at)
          VALUES (${userId}, ${qh.startTime}, ${qh.endTime}, ${qh.timezone}, now())
          ON CONFLICT (user_id) DO UPDATE SET
            start_time = EXCLUDED.start_time,
            end_time   = EXCLUDED.end_time,
            timezone   = EXCLUDED.timezone,
            updated_at = now()
          RETURNING 1
        )
        SELECT
          NOT EXISTS (
            SELECT 1 FROM prev
            WHERE start_time = ${qh.startTime}::time
              AND end_time   = ${qh.endTime}::time
              AND timezone   = ${qh.timezone}
          ) AS changed
        FROM upsert;
      `);
      const row = result.rows[0];
      return { changed: row?.changed ?? false };
    },

    async clearQuietHours(userId) {
      const result = await db
        .delete(userQuietHours)
        .where(eq(userQuietHours.userId, userId))
        .returning({ userId: userQuietHours.userId });
      return { changed: result.length > 0 };
    },
  };
}

// Postgres returns TIME as "HH:MM:SS"; trim seconds for the API surface.
function normaliseTime(value: string): string {
  return value.length >= 5 ? value.slice(0, 5) : value;
}
