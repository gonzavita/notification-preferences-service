import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadConfig } from "../../config.js";
import { createDb, createPool } from "./client.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL);
  const db = createDb(pool);
  // eslint-disable-next-line no-console
  console.log("Running migrations…");
  await migrate(db, { migrationsFolder: "./src/infrastructure/db/migrations" });
  // eslint-disable-next-line no-console
  console.log("Migrations applied.");
  await pool.end();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
