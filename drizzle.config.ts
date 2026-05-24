import type { Config } from "drizzle-kit";

export default {
  schema: "./src/infrastructure/db/schema.ts",
  out: "./src/infrastructure/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgres://nps:nps@localhost:5432/notification_preferences",
  },
  strict: true,
  verbose: true,
} satisfies Config;
