import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDefaults, setupTestDb, type TestDb } from "./helpers/testDb.js";
import { makeService } from "./helpers/factory.js";
import type { PreferencesService } from "../src/application/preferencesService.js";

let testDb: TestDb;
let service: PreferencesService;

beforeAll(async () => {
  testDb = await setupTestDb();
  ({ service } = makeService(testDb.db));
});

afterAll(async () => {
  await testDb.close();
});

beforeEach(async () => {
  await testDb.reset();
  await seedDefaults(testDb.db);
});

describe("Scenario 1: new user receives defaults", () => {
  it("returns the full default matrix for an unknown user", async () => {
    const result = await service.getUserPreferences("new-user");
    expect(result.userId).toBe("new-user");
    expect(result.quietHours).toBeNull();

    const txEmail = result.preferences.find(
      (p) => p.notificationType === "transactional" && p.channel === "email",
    );
    const mktEmail = result.preferences.find(
      (p) => p.notificationType === "marketing" && p.channel === "email",
    );
    expect(txEmail).toMatchObject({ enabled: true, source: "default" });
    expect(mktEmail).toMatchObject({ enabled: false, source: "default" });
  });

  it("evaluate honors defaults: transactional_email allowed, marketing_email denied", async () => {
    const allow = await service.evaluate({
      userId: "new-user",
      notificationType: "transactional",
      channel: "email",
      region: "US",
      datetime: new Date("2026-05-21T15:00:00Z"),
    });
    expect(allow.decision).toBe("allow");

    const deny = await service.evaluate({
      userId: "new-user",
      notificationType: "marketing",
      channel: "email",
      region: "US",
      datetime: new Date("2026-05-21T15:00:00Z"),
    });
    expect(deny.decision).toBe("deny");
    expect(deny.reason).toBe("default_disabled");
  });
});

describe("Scenario 2: user changes preferences", () => {
  it("disabling marketing/email is reflected in GET and evaluate", async () => {
    // Start: enable marketing/email so we have something to turn off.
    await service.updateUserPreferences("u2", {
      preferences: [
        { notificationType: "marketing", channel: "email", enabled: true },
      ],
    });

    const before = await service.evaluate({
      userId: "u2",
      notificationType: "marketing",
      channel: "email",
      region: "US",
      datetime: new Date("2026-05-21T15:00:00Z"),
    });
    expect(before.decision).toBe("allow");

    // Now disable.
    const update = await service.updateUserPreferences("u2", {
      preferences: [
        { notificationType: "marketing", channel: "email", enabled: false },
      ],
    });
    expect(update.applied).toBe(1);

    const view = await service.getUserPreferences("u2");
    const mkt = view.preferences.find(
      (p) => p.notificationType === "marketing" && p.channel === "email",
    );
    expect(mkt).toMatchObject({ enabled: false, source: "user" });

    const after = await service.evaluate({
      userId: "u2",
      notificationType: "marketing",
      channel: "email",
      region: "US",
      datetime: new Date("2026-05-21T15:00:00Z"),
    });
    expect(after.decision).toBe("deny");
    expect(after.reason).toBe("user_disabled");
  });

  it("disabling marketing leaves transactional untouched", async () => {
    await service.updateUserPreferences("u2b", {
      preferences: [
        { notificationType: "marketing", channel: "email", enabled: false },
      ],
    });
    const tx = await service.evaluate({
      userId: "u2b",
      notificationType: "transactional",
      channel: "email",
      region: "US",
      datetime: new Date("2026-05-21T15:00:00Z"),
    });
    expect(tx.decision).toBe("allow");
  });
});

describe("Scenario 3: quiet hours", () => {
  it("blocks marketing push inside the window in the user timezone", async () => {
    await service.updateUserPreferences("u3", {
      preferences: [
        { notificationType: "marketing", channel: "push", enabled: true },
      ],
      quietHours: {
        startTime: "22:00",
        endTime: "08:00",
        timezone: "Europe/Moscow",
      },
    });

    // 20:30 UTC = 23:30 in Europe/Moscow (UTC+3) → inside window
    const denied = await service.evaluate({
      userId: "u3",
      notificationType: "marketing",
      channel: "push",
      region: "RU",
      datetime: new Date("2026-05-21T20:30:00Z"),
    });
    expect(denied.decision).toBe("deny");
    expect(denied.reason).toBe("quiet_hours");

    // 12:00 UTC = 15:00 Moscow → outside window
    const allowed = await service.evaluate({
      userId: "u3",
      notificationType: "marketing",
      channel: "push",
      region: "RU",
      datetime: new Date("2026-05-21T12:00:00Z"),
    });
    expect(allowed.decision).toBe("allow");
  });

  it("transactional notifications bypass quiet hours", async () => {
    await service.updateUserPreferences("u3b", {
      quietHours: {
        startTime: "22:00",
        endTime: "08:00",
        timezone: "Europe/Moscow",
      },
    });

    const result = await service.evaluate({
      userId: "u3b",
      notificationType: "transactional",
      channel: "push",
      region: "RU",
      datetime: new Date("2026-05-21T20:30:00Z"),
    });
    expect(result.decision).toBe("allow");
  });
});

describe("Scenario 4: global policies", () => {
  it("denies marketing_sms in EU regardless of user opt-in", async () => {
    const { service, policies } = makeService(testDb.db);
    await policies.create({
      notificationType: "marketing",
      channel: "sms",
      region: "EU",
      action: "deny",
      description: "GDPR — no marketing SMS in EU without re-consent",
    });

    // User explicitly opts in.
    await service.updateUserPreferences("u4", {
      preferences: [
        { notificationType: "marketing", channel: "sms", enabled: true },
      ],
    });

    const res = await service.evaluate({
      userId: "u4",
      notificationType: "marketing",
      channel: "sms",
      region: "EU",
      datetime: new Date("2026-05-21T15:00:00Z"),
    });
    expect(res.decision).toBe("deny");
    expect(res.reason).toBe("blocked_by_global_policy");
    expect(res.details?.matchedPolicyId).toBeDefined();

    // Same user in US: allowed.
    const us = await service.evaluate({
      userId: "u4",
      notificationType: "marketing",
      channel: "sms",
      region: "US",
      datetime: new Date("2026-05-21T15:00:00Z"),
    });
    expect(us.decision).toBe("allow");
  });
});

describe("Scenario 5: idempotency", () => {
  it("applying the same opt-out twice yields the same state and no second change", async () => {
    const first = await service.updateUserPreferences("u5", {
      preferences: [
        { notificationType: "marketing", channel: "email", enabled: false },
      ],
    });
    const second = await service.updateUserPreferences("u5", {
      preferences: [
        { notificationType: "marketing", channel: "email", enabled: false },
      ],
    });

    expect(first.applied).toBe(1);
    expect(first.unchanged).toBe(0);
    expect(second.applied).toBe(0);
    expect(second.unchanged).toBe(1);

    const view = await service.getUserPreferences("u5");
    const mkt = view.preferences.find(
      (p) => p.notificationType === "marketing" && p.channel === "email",
    );
    expect(mkt).toMatchObject({ enabled: false, source: "user" });
  });

  it("setting identical quiet hours twice is a no-op the second time", async () => {
    const qh = {
      startTime: "22:00",
      endTime: "08:00",
      timezone: "Europe/Moscow",
    };
    const first = await service.updateUserPreferences("u5b", { quietHours: qh });
    const second = await service.updateUserPreferences("u5b", { quietHours: qh });
    expect(first.quietHours).toBe("set");
    expect(second.quietHours).toBe("unchanged");
  });

  it("clearing quiet hours twice is a no-op the second time", async () => {
    await service.updateUserPreferences("u5c", {
      quietHours: {
        startTime: "22:00",
        endTime: "08:00",
        timezone: "UTC",
      },
    });
    const first = await service.updateUserPreferences("u5c", {
      quietHours: null,
    });
    const second = await service.updateUserPreferences("u5c", {
      quietHours: null,
    });
    expect(first.quietHours).toBe("cleared");
    expect(second.quietHours).toBe("noop");
  });
});
