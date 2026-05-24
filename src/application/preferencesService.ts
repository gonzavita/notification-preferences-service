import type { AppLogger } from "../infrastructure/logger.js";
import type { PreferencesRepository } from "../infrastructure/repositories/preferencesRepository.js";
import type { PoliciesRepository } from "../infrastructure/repositories/policiesRepository.js";
import {
  buildEffectivePreferences,
  evaluate,
  makeContext,
} from "../domain/evaluator.js";
import {
  isValidTimeString,
  isValidTimezone,
} from "../domain/quietHours.js";
import type {
  Channel,
  EvaluationInput,
  EvaluationResult,
  NotificationType,
  QuietHours,
  UserPreferences,
} from "../domain/types.js";

export interface PreferenceUpdate {
  notificationType: NotificationType;
  channel: Channel;
  enabled: boolean;
}

export interface UpdateRequest {
  preferences?: PreferenceUpdate[];
  quietHours?: QuietHours | null; // null explicitly clears
}

export interface UpdateResult {
  applied: number;
  unchanged: number;
  quietHours: "set" | "cleared" | "unchanged" | "noop";
}

export interface PreferencesService {
  getUserPreferences(userId: string): Promise<UserPreferences>;
  updateUserPreferences(
    userId: string,
    request: UpdateRequest,
  ): Promise<UpdateResult>;
  evaluate(input: EvaluationInput): Promise<EvaluationResult>;
}

export function createPreferencesService(deps: {
  prefs: PreferencesRepository;
  policies: PoliciesRepository;
  logger: AppLogger;
}): PreferencesService {
  const { prefs, policies, logger } = deps;

  return {
    async getUserPreferences(userId) {
      const [defaults, overrides, quietHours] = await Promise.all([
        prefs.listDefaults(),
        prefs.listUserOverrides(userId),
        prefs.getQuietHours(userId),
      ]);
      return {
        userId,
        preferences: buildEffectivePreferences(defaults, overrides),
        quietHours,
      };
    },

    async updateUserPreferences(userId, request) {
      let applied = 0;
      let unchanged = 0;
      let qhStatus: UpdateResult["quietHours"] = "noop";

      if (request.preferences && request.preferences.length > 0) {
        for (const p of request.preferences) {
          const { changed } = await prefs.upsertUserPreference(
            userId,
            p.notificationType,
            p.channel,
            p.enabled,
          );
          if (changed) {
            applied++;
            logger.info(
              {
                event: "preference.changed",
                userId,
                notificationType: p.notificationType,
                channel: p.channel,
                enabled: p.enabled,
              },
              "user preference updated",
            );
          } else {
            unchanged++;
            logger.debug(
              {
                event: "preference.noop",
                userId,
                notificationType: p.notificationType,
                channel: p.channel,
              },
              "user preference unchanged (idempotent)",
            );
          }
        }
      }

      if (request.quietHours === null) {
        const { changed } = await prefs.clearQuietHours(userId);
        qhStatus = changed ? "cleared" : "noop";
        if (changed) {
          logger.info(
            { event: "quiet_hours.cleared", userId },
            "quiet hours cleared",
          );
        }
      } else if (request.quietHours) {
        const qh = request.quietHours;
        if (!isValidTimeString(qh.startTime) || !isValidTimeString(qh.endTime)) {
          throw new ValidationError("quiet hours times must be HH:MM (24h)");
        }
        if (!isValidTimezone(qh.timezone)) {
          throw new ValidationError(`invalid IANA timezone: ${qh.timezone}`);
        }
        const { changed } = await prefs.upsertQuietHours(userId, qh);
        qhStatus = changed ? "set" : "unchanged";
        if (changed) {
          logger.info(
            { event: "quiet_hours.set", userId, ...qh },
            "quiet hours updated",
          );
        }
      }

      return { applied, unchanged, quietHours: qhStatus };
    },

    async evaluate(input) {
      const [defaults, userOverride, quietHours, matchingPolicies] =
        await Promise.all([
          prefs.listDefaults(),
          prefs.getUserOverride(
            input.userId,
            input.notificationType,
            input.channel,
          ),
          prefs.getQuietHours(input.userId),
          policies.findMatching(
            input.notificationType,
            input.channel,
            input.region,
          ),
        ]);

      const ctx = makeContext({
        defaults,
        userOverride,
        quietHours,
        matchingPolicies,
      });
      const result = evaluate(input, ctx);

      // Hot-path log. In production this would feed a counter (decision label
      // and reason as dimensions) — see README.
      logger.info(
        {
          event: "evaluation.decision",
          userId: input.userId,
          notificationType: input.notificationType,
          channel: input.channel,
          region: input.region,
          datetime: input.datetime.toISOString(),
          decision: result.decision,
          reason: result.reason,
        },
        "notification evaluation",
      );

      return result;
    },
  };
}

export class ValidationError extends Error {
  readonly code = "VALIDATION_ERROR" as const;
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}
