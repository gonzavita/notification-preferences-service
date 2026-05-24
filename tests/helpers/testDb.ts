import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pkg from "pg";
import {
  createDb,
  createPool,
  type Database,
} from "../../src/infrastructure/db/client.js";

const { Pool } = pkg;

const ADMIN_URL =
  process.env.TEST_ADMIN_DATABASE_URL ??
  "postgres://nps:nps@localhost:5432/postgres";

const TEST_DB_NAME = `nps_test_${process.pid}`;

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  `postgres://nps:nps@localhost:5432/${TEST_DB_NAME}`;

export interface TestDb {
  db: Database;
  pool: pkg.Pool;
  databaseUrl: string;
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Creates an isolated Postgres database per test process, runs migrations,
 * and returns a Drizzle handle. `reset()` truncates all tables between tests
 * to keep them independent without paying the migration cost each time.
 */
export async function setupTestDb(): Promise<TestDb> {
  if (!process.env.TEST_DATABASE_URL) {
    // Bootstrap a fresh DB on the local postgres container if no override.
    const admin = new Pool({ connectionString: ADMIN_URL });
    try {
      await admin.query(`DROP DATABASE IF EXISTS "${TEST_DB_NAME}" WITH (FORCE)`);
      await admin.query(`CREATE DATABASE "${TEST_DB_NAME}"`);
    } finally {
      await admin.end();
    }
  }

  const pool = createPool(TEST_DB_URL);
  const db = createDb(pool);

  await migrate(db, { migrationsFolder: "./src/infrastructure/db/migrations" });

  return {
    db,
    pool,
    databaseUrl: TEST_DB_URL,
    async reset() {
      await db.execute(sql`
        TRUNCATE TABLE
          user_preferences,
          user_quiet_hours,
          default_preferences,
          global_policies
        RESTART IDENTITY CASCADE;
      `);
    },
    async close() {
      await pool.end();
      if (!process.env.TEST_DATABASE_URL) {
        const admin = new Pool({ connectionString: ADMIN_URL });
        try {
          await admin.query(
            `DROP DATABASE IF EXISTS "${TEST_DB_NAME}" WITH (FORCE)`,
          );
        } finally {
          await admin.end();
        }
      }
    },
  };
}

/**
 * Inserts the same default-preferences matrix the seed script writes, so each
 * test starts from a realistic baseline.
 */
export async function seedDefaults(db: Database): Promise<void> {
  await db.execute(sql`
    INSERT INTO default_preferences (notification_type, channel, enabled) VALUES
      ('transactional',   'email',     true),
      ('transactional',   'sms',       true),
      ('transactional',   'push',      true),
      ('transactional',   'messenger', true),
      ('security',        'email',     true),
      ('security',        'sms',       true),
      ('security',        'push',      true),
      ('security',        'messenger', true),
      ('marketing',       'email',     false),
      ('marketing',       'sms',       false),
      ('marketing',       'push',      false),
      ('marketing',       'messenger', false),
      ('product_updates', 'email',     false),
      ('product_updates', 'sms',       false),
      ('product_updates', 'push',      false),
      ('product_updates', 'messenger', false)
    ON CONFLICT (notification_type, channel) DO NOTHING;
  `);
}
