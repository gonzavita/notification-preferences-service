import pino from "pino";
import type { Database } from "../../src/infrastructure/db/client.js";
import { createPreferencesRepository } from "../../src/infrastructure/repositories/preferencesRepository.js";
import { createPoliciesRepository } from "../../src/infrastructure/repositories/policiesRepository.js";
import { createPreferencesService } from "../../src/application/preferencesService.js";

export function makeService(db: Database) {
  const logger = pino({ level: "silent" });
  const prefs = createPreferencesRepository(db);
  const policies = createPoliciesRepository(db);
  const service = createPreferencesService({ prefs, policies, logger });
  return { service, prefs, policies, logger };
}
