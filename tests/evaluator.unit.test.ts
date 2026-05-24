import { describe, expect, it } from "vitest";
import { evaluate, makeContext } from "../src/domain/evaluator.js";
import type {
  EvaluationInput,
  GlobalPolicy,
  PreferenceEntry,
} from "../src/domain/types.js";

const defaults = [
  { notificationType: "transactional", channel: "email", enabled: true },
  { notificationType: "marketing",     channel: "email", enabled: false },
  { notificationType: "marketing",     channel: "push",  enabled: false },
] as const;

const baseInput: EvaluationInput = {
  userId: "u1",
  notificationType: "marketing",
  channel: "email",
  region: "US",
  datetime: new Date("2026-05-21T15:00:00Z"),
};

describe("evaluator (pure)", () => {
  it("denies marketing for a new user because default is off", () => {
    const res = evaluate(baseInput, makeContext({ defaults }));
    expect(res.decision).toBe("deny");
    expect(res.reason).toBe("default_disabled");
  });

  it("allows transactional for a new user because default is on", () => {
    const res = evaluate(
      { ...baseInput, notificationType: "transactional" },
      makeContext({ defaults }),
    );
    expect(res.decision).toBe("allow");
  });

  it("user opt-in overrides a disabled default", () => {
    const userOverride: PreferenceEntry = {
      notificationType: "marketing",
      channel: "email",
      enabled: true,
      source: "user",
    };
    const res = evaluate(baseInput, makeContext({ defaults, userOverride }));
    expect(res.decision).toBe("allow");
  });

  it("user opt-out denies even when default is on", () => {
    const userOverride: PreferenceEntry = {
      notificationType: "transactional",
      channel: "email",
      enabled: false,
      source: "user",
    };
    const res = evaluate(
      { ...baseInput, notificationType: "transactional" },
      makeContext({ defaults, userOverride }),
    );
    expect(res.decision).toBe("deny");
    expect(res.reason).toBe("user_disabled");
  });

  it("global deny policy wins over user opt-in", () => {
    const policy: GlobalPolicy = {
      id: "00000000-0000-0000-0000-000000000001",
      notificationType: "marketing",
      channel: null,
      region: "EU",
      action: "deny",
      description: "EU marketing ban",
    };
    const res = evaluate(
      { ...baseInput, region: "EU" },
      makeContext({
        defaults,
        userOverride: {
          notificationType: "marketing",
          channel: "email",
          enabled: true,
          source: "user",
        },
        matchingPolicies: [policy],
      }),
    );
    expect(res.decision).toBe("deny");
    expect(res.reason).toBe("blocked_by_global_policy");
    expect(res.details?.matchedPolicyId).toBe(policy.id);
  });

  it("quiet hours block marketing pushes but not transactional", () => {
    const qh = { startTime: "22:00", endTime: "08:00", timezone: "UTC" };
    const at = new Date("2026-05-21T23:30:00Z"); // inside window in UTC

    const denied = evaluate(
      { ...baseInput, channel: "push", datetime: at },
      makeContext({
        defaults,
        userOverride: {
          notificationType: "marketing",
          channel: "push",
          enabled: true,
          source: "user",
        },
        quietHours: qh,
      }),
    );
    expect(denied.decision).toBe("deny");
    expect(denied.reason).toBe("quiet_hours");

    const allowed = evaluate(
      {
        ...baseInput,
        notificationType: "transactional",
        channel: "push",
        datetime: at,
      },
      makeContext({ defaults, quietHours: qh }),
    );
    expect(allowed.decision).toBe("allow");
  });

  it("quiet hours respect the user timezone (Asia/Tokyo)", () => {
    const qh = {
      startTime: "22:00",
      endTime: "08:00",
      timezone: "Asia/Tokyo",
    };
    // 14:00 UTC = 23:00 in Tokyo → inside window
    const inWindow = new Date("2026-05-21T14:00:00Z");
    // 04:00 UTC = 13:00 in Tokyo → outside window
    const outOfWindow = new Date("2026-05-21T04:00:00Z");

    const userOverride: PreferenceEntry = {
      notificationType: "marketing",
      channel: "push",
      enabled: true,
      source: "user",
    };

    const denied = evaluate(
      { ...baseInput, channel: "push", datetime: inWindow },
      makeContext({ defaults, userOverride, quietHours: qh }),
    );
    expect(denied.decision).toBe("deny");
    expect(denied.reason).toBe("quiet_hours");

    const allowed = evaluate(
      { ...baseInput, channel: "push", datetime: outOfWindow },
      makeContext({ defaults, userOverride, quietHours: qh }),
    );
    expect(allowed.decision).toBe("allow");
  });

  it("does not consider quiet hours if the baseline is already off", () => {
    // No user override → marketing/email is off by default. Quiet hours
    // shouldn't cause us to invent a different reason.
    const qh = { startTime: "22:00", endTime: "08:00", timezone: "UTC" };
    const res = evaluate(
      { ...baseInput, datetime: new Date("2026-05-21T23:30:00Z") },
      makeContext({ defaults, quietHours: qh }),
    );
    expect(res.decision).toBe("deny");
    expect(res.reason).toBe("default_disabled");
  });
});
