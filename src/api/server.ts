import Fastify, { type FastifyInstance } from "fastify";
import sensible from "@fastify/sensible";
import { ZodError } from "zod";
import type { AppLogger } from "../infrastructure/logger.js";
import type { PreferencesService } from "../application/preferencesService.js";
import type { PoliciesRepository } from "../infrastructure/repositories/policiesRepository.js";
import { registerPreferenceRoutes } from "./routes/preferences.js";
import { registerPolicyRoutes } from "./routes/policies.js";

export interface ServerDeps {
  service: PreferencesService;
  policies: PoliciesRepository;
  logger: AppLogger;
}

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({ loggerInstance: deps.logger });

  await app.register(sensible);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        issues: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }
    deps.logger.error({ err }, "unhandled request error");
    return reply.code(500).send({
      error: "INTERNAL_ERROR",
      message: "internal server error",
    });
  });

  app.get("/healthz", async () => ({ status: "ok" }));

  registerPreferenceRoutes(app, deps.service);
  registerPolicyRoutes(app, deps.policies);

  return app;
}
