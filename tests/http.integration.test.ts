import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import pino from "pino";
import { seedDefaults, setupTestDb, type TestDb } from "./helpers/testDb.js";
import { createPreferencesRepository } from "../src/infrastructure/repositories/preferencesRepository.js";
import { createPoliciesRepository } from "../src/infrastructure/repositories/policiesRepository.js";
import { createPreferencesService } from "../src/application/preferencesService.js";
import { buildServer } from "../src/api/server.js";

let testDb: TestDb;
let app: FastifyInstance;

beforeAll(async () => {
  testDb = await setupTestDb();
  const logger = pino({ level: "silent" });
  const prefs = createPreferencesRepository(testDb.db);
  const policies = createPoliciesRepository(testDb.db);
  const service = createPreferencesService({ prefs, policies, logger });
  app = await buildServer({ service, policies, logger });
});

afterAll(async () => {
  await app.close();
  await testDb.close();
});

beforeEach(async () => {
  await testDb.reset();
  await seedDefaults(testDb.db);
});

describe("HTTP API", () => {
  it("GET /users/:id/preferences returns defaults for an unknown user", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/users/alice/preferences",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      userId: string;
      preferences: Array<{
        notificationType: string;
        channel: string;
        enabled: boolean;
        source: string;
      }>;
    };
    expect(body.userId).toBe("alice");
    expect(body.preferences.length).toBeGreaterThan(0);
    expect(
      body.preferences.every((p) => p.source === "default"),
    ).toBe(true);
  });

  it("POST /users/:id/preferences then POST /evaluate reflects the change", async () => {
    const post = await app.inject({
      method: "POST",
      url: "/users/bob/preferences",
      payload: {
        preferences: [
          { notificationType: "marketing", channel: "email", enabled: true },
        ],
      },
    });
    expect(post.statusCode).toBe(200);
    expect(post.json()).toMatchObject({ applied: 1, unchanged: 0 });

    const ev = await app.inject({
      method: "POST",
      url: "/evaluate",
      payload: {
        userId: "bob",
        notificationType: "marketing",
        channel: "email",
        region: "US",
        datetime: "2026-05-21T15:00:00Z",
      },
    });
    expect(ev.statusCode).toBe(200);
    expect(ev.json()).toMatchObject({ decision: "allow", reason: "allowed" });
  });

  it("POST /evaluate matches the task spec example shape", async () => {
    // Create the EU marketing-SMS policy from the brief and exercise it.
    await app.inject({
      method: "POST",
      url: "/policies",
      payload: {
        notificationType: "marketing",
        channel: "sms",
        region: "EU",
        action: "deny",
        description: "EU marketing SMS ban",
      },
    });

    const ev = await app.inject({
      method: "POST",
      url: "/evaluate",
      payload: {
        userId: "user-1",
        notificationType: "marketing",
        channel: "sms",
        region: "EU",
        datetime: "2026-05-21T21:30:00Z",
      },
    });
    expect(ev.statusCode).toBe(200);
    const body = ev.json() as { decision: string; reason: string };
    expect(body.decision).toBe("deny");
    expect(body.reason).toBe("blocked_by_global_policy");
  });

  it("validation errors come back as 400 with a structured payload", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/evaluate",
      payload: {
        userId: "x",
        notificationType: "not_a_real_type",
        channel: "email",
        region: "US",
        datetime: "2026-05-21T15:00:00Z",
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "VALIDATION_ERROR" });
  });
});
