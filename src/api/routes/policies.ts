import type { FastifyInstance } from "fastify";
import type { PoliciesRepository } from "../../infrastructure/repositories/policiesRepository.js";
import { policyCreateSchema } from "../schemas.js";

/**
 * Admin-style endpoint to author global policies. In production this would sit
 * behind an internal-only network boundary and/or RBAC; out of scope here.
 */
export function registerPolicyRoutes(
  app: FastifyInstance,
  policies: PoliciesRepository,
): void {
  app.get("/policies", async (_req, reply) => {
    const rows = await policies.list();
    return reply.send(rows);
  });

  app.post("/policies", async (req, reply) => {
    const body = policyCreateSchema.parse(req.body);
    const created = await policies.create({
      notificationType: body.notificationType ?? null,
      channel: body.channel ?? null,
      region: body.region ?? null,
      action: body.action,
      description: body.description ?? null,
    });
    return reply.code(201).send(created);
  });
}
