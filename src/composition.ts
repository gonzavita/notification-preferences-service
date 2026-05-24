import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { loadConfig, type AppConfig } from "./config.js";
import { createDb, createPool } from "./infrastructure/db/client.js";
import { createLogger, type AppLogger } from "./infrastructure/logger.js";
import { createPreferencesRepository } from "./infrastructure/repositories/preferencesRepository.js";
import { createPoliciesRepository } from "./infrastructure/repositories/policiesRepository.js";
import { createPreferencesService } from "./application/preferencesService.js";
import { buildServer } from "./api/server.js";

export interface AppContainer {
  config: AppConfig;
  logger: AppLogger;
  pool: Pool;
  server: FastifyInstance;
}

export async function buildApp(
  overrides: Partial<AppConfig> = {},
): Promise<AppContainer> {
  const config = { ...loadConfig(), ...overrides };
  const logger = createLogger(config.LOG_LEVEL);
  const pool = createPool(config.DATABASE_URL);
  const db = createDb(pool);

  const prefsRepo = createPreferencesRepository(db);
  const policiesRepo = createPoliciesRepository(db);
  const service = createPreferencesService({
    prefs: prefsRepo,
    policies: policiesRepo,
    logger,
  });
  const server = await buildServer({
    service,
    policies: policiesRepo,
    logger,
  });

  return { config, logger, pool, server };
}
