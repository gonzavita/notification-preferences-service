import { z } from "zod";
import {
  CHANNELS,
  NOTIFICATION_TYPES,
  REGIONS,
} from "../domain/types.js";

export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export const channelSchema = z.enum(CHANNELS);
export const regionSchema = z.enum(REGIONS);

const timeStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "must be HH:MM (24h)");

export const quietHoursSchema = z.object({
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  timezone: z.string().min(1),
});

export const preferenceUpdateSchema = z.object({
  notificationType: notificationTypeSchema,
  channel: channelSchema,
  enabled: z.boolean(),
});

export const updateRequestSchema = z
  .object({
    preferences: z.array(preferenceUpdateSchema).optional(),
    /**
     * `null` clears any existing quiet-hours window. Omitting the field means
     * "don't touch quiet hours".
     */
    quietHours: quietHoursSchema.nullable().optional(),
  })
  .refine(
    (v) => v.preferences !== undefined || v.quietHours !== undefined,
    { message: "request must include preferences or quietHours" },
  );

export const evaluateRequestSchema = z.object({
  userId: z.string().min(1),
  notificationType: notificationTypeSchema,
  channel: channelSchema,
  region: regionSchema,
  datetime: z
    .string()
    .datetime({ offset: true })
    .transform((s) => new Date(s)),
});

export const policyCreateSchema = z
  .object({
    notificationType: notificationTypeSchema.nullable().optional(),
    channel: channelSchema.nullable().optional(),
    region: regionSchema.nullable().optional(),
    action: z.enum(["allow", "deny"]),
    description: z.string().nullable().optional(),
  })
  .refine(
    (v) =>
      v.notificationType !== undefined ||
      v.channel !== undefined ||
      v.region !== undefined,
    { message: "policy must constrain at least one of type/channel/region" },
  );
