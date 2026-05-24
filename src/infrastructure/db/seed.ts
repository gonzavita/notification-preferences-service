import { sql } from "drizzle-orm";
import { loadConfig } from "../../config.js";
import { CHANNELS, NOTIFICATION_TYPES } from "../../domain/types.js";
import { createDb, createPool } from "./client.js";
import { defaultPreferences } from "./schema.js";

/**
 * Seeds the system-wide default preferences matrix. Transactional/security
 * channels default to ON; marketing/product_updates default to OFF — a safe
 * baseline that errs on the side of compliance.
 */
function buildDefaults(): Array<{
  notificationType: string;
  channel: string;
  enabled: boolean;
}> {
  const rows: Array<{
    notificationType: string;
    channel: string;
    enabled: boolean;
  }> = [];
  for (const type of NOTIFICATION_TYPES) {
    for (const channel of CHANNELS) {
      const enabled = type === "transactional" || type === "security";
      rows.push({ notificationType: type, channel, enabled });
    }
  }
  return rows;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL);
  const db = createDb(pool);
  const rows = buildDefaults();

  // Idempotent seed: upsert on the (type, channel) unique key.
  await db
    .insert(defaultPreferences)
    .values(rows)
    .onConflictDoUpdate({
      target: [
        defaultPreferences.notificationType,
        defaultPreferences.channel,
      ],
      set: {
        enabled: sql`excluded.enabled`,
        updatedAt: sql`now()`,
      },
    });

  // eslint-disable-next-line no-console
  console.log(`Seeded ${rows.length} default preference rows.`);
  await pool.end();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
