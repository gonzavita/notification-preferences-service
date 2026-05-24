import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ValidationError } from "../../application/preferencesService.js";
import type { PreferencesService } from "../../application/preferencesService.js";
import {
  evaluateRequestSchema,
  updateRequestSchema,
} from "../schemas.js";

const userIdParam = z.object({ id: z.string().min(1) });

export function registerPreferenceRoutes(
  app: FastifyInstance,
  service: PreferencesService,
): void {
  app.get("/users/:id/preferences", async (req, reply) => {
    const { id } = userIdParam.parse(req.params);
    const result = await service.getUserPreferences(id);
    return reply.send(result);
  });

  app.post("/users/:id/preferences", async (req, reply) => {
    const { id } = userIdParam.parse(req.params);
    const body = updateRequestSchema.parse(req.body);
    try {
      const result = await service.updateUserPreferences(id, body);
      return reply.send(result);
    } catch (err) {
      if (err instanceof ValidationError) {
        return reply.code(400).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.post("/evaluate", async (req, reply) => {
    const input = evaluateRequestSchema.parse(req.body);
    const result = await service.evaluate(input);
    return reply.send({
      decision: result.decision,
      reason: result.reason,
      details: result.details,
    });
  });
}
