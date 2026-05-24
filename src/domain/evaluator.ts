import type {
  Channel,
  EvaluationInput,
  EvaluationResult,
  GlobalPolicy,
  NotificationType,
  PreferenceEntry,
  QuietHours,
  Region,
} from "./types.js";
import { isWithinQuietHours, shouldBypassQuietHours } from "./quietHours.js";

/**
 * Context the evaluator needs. The evaluator is pure: callers (the
 * application service) fetch the data once and pass it in. This keeps the
 * decision pipeline isolated from IO and trivial to unit-test.
 */
export interface EvaluationContext {
  defaults: ReadonlyArray<{
    notificationType: NotificationType;
    channel: Channel;
    enabled: boolean;
  }>;
  userOverride: PreferenceEntry | null;
  quietHours: QuietHours | null;
  matchingPolicies: ReadonlyArray<GlobalPolicy>;
}

/**
 * Decision order (most authoritative first):
 *   1. Global deny policy   → deny "blocked_by_global_policy"
 *   2. User explicit OFF    → deny "user_disabled"
 *   3. Quiet hours          → deny "quiet_hours" (unless type bypasses)
 *   4. User explicit ON     → allow
 *   5. Default ON           → allow
 *   6. Default OFF / absent → deny "default_disabled"
 *
 * Why deny-first global policies: compliance constraints (GDPR, regional
 * marketing bans) must trump anything a user has chosen, including explicit
 * opt-ins. An explicit `action='allow'` policy is treated as a wildcard match
 * that does NOT short-circuit — user/default rules still apply.
 */
export function evaluate(
  input: EvaluationInput,
  ctx: EvaluationContext,
): EvaluationResult {
  // 1. Global deny policies win unconditionally.
  const denyPolicy = ctx.matchingPolicies.find((p) => p.action === "deny");
  if (denyPolicy) {
    return {
      decision: "deny",
      reason: "blocked_by_global_policy",
      details: { matchedPolicyId: denyPolicy.id },
    };
  }

  // 2. User explicit OFF.
  if (ctx.userOverride && !ctx.userOverride.enabled) {
    return { decision: "deny", reason: "user_disabled" };
  }

  // 3. Quiet hours (only if the user has explicitly enabled it or the default
  //    is enabled — no point blocking on quiet hours if we'd block anyway).
  const baselineEnabled = computeBaseline(
    ctx.defaults,
    ctx.userOverride,
    input.notificationType,
    input.channel,
  );

  if (
    baselineEnabled &&
    ctx.quietHours &&
    !shouldBypassQuietHours(input.notificationType) &&
    isWithinQuietHours(input.datetime, ctx.quietHours)
  ) {
    return {
      decision: "deny",
      reason: "quiet_hours",
      details: { quietHours: ctx.quietHours },
    };
  }

  // 4-6. Baseline allow/deny.
  if (baselineEnabled) {
    return { decision: "allow", reason: "allowed" };
  }
  return {
    decision: "deny",
    reason: ctx.userOverride ? "user_disabled" : "default_disabled",
  };
}

function computeBaseline(
  defaults: EvaluationContext["defaults"],
  userOverride: PreferenceEntry | null,
  type: NotificationType,
  channel: Channel,
): boolean {
  if (userOverride) return userOverride.enabled;
  const def = defaults.find(
    (d) => d.notificationType === type && d.channel === channel,
  );
  // Absent default is treated as disabled — fail-closed.
  return def?.enabled ?? false;
}

/**
 * Merges defaults and per-user overrides into the full preference view that
 * the GET endpoint returns. The user view always lists every (type, channel)
 * pair, tagged with whether the effective setting came from a user override
 * or the system default.
 */
export function buildEffectivePreferences(
  defaults: EvaluationContext["defaults"],
  overrides: ReadonlyArray<{
    notificationType: NotificationType;
    channel: Channel;
    enabled: boolean;
  }>,
): PreferenceEntry[] {
  const overrideMap = new Map<string, boolean>();
  for (const o of overrides) {
    overrideMap.set(keyOf(o.notificationType, o.channel), o.enabled);
  }
  return defaults.map((d) => {
    const k = keyOf(d.notificationType, d.channel);
    const override = overrideMap.get(k);
    return {
      notificationType: d.notificationType,
      channel: d.channel,
      enabled: override ?? d.enabled,
      source: override === undefined ? "default" : "user",
    };
  });
}

function keyOf(type: NotificationType, channel: Channel): string {
  return `${type}:${channel}`;
}

/**
 * Helper for ad-hoc tests that don't need the full plumbing: build an
 * EvaluationContext from minimal data.
 */
export function makeContext(
  partial: Partial<EvaluationContext>,
): EvaluationContext {
  return {
    defaults: partial.defaults ?? [],
    userOverride: partial.userOverride ?? null,
    quietHours: partial.quietHours ?? null,
    matchingPolicies: partial.matchingPolicies ?? [],
  };
}

// Re-export Region for ergonomics in tests; it lives in types.ts.
export type { Region };
