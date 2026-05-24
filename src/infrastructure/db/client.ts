import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pkg from "pg";
import * as schema from "./schema.js";

const { Pool } = pkg;

export type Database = NodePgDatabase<typeof schema>;

export function createPool(databaseUrl: string): pkg.Pool {
  return new Pool({ connectionString: databaseUrl, max: 10 });
}

export function createDb(pool: pkg.Pool): Database {
  return drizzle(pool, { schema });
}

export { schema };
