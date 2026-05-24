/**
 * Domain types for the Notification Preferences Service.
 *
 * Semantic split:
 *   - NotificationType describes *what kind* of message (transactional, marketing, …).
 *   - Channel describes *how* it is delivered (email, sms, push, messenger).
 *   - Region is the user's regulatory jurisdiction used by global policies (EU, US, …).
 *
 * Pairs of (type, channel) are what users opt in/out of. A request to send is
 * evaluated against the full tuple (userId, type, channel, region, datetime).
 */

export const NOTIFICATION_TYPES = [
  "transactional",
  "marketing",
  "security",
  "product_updates",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CHANNELS = ["email", "sms", "push", "messenger"] as const;
export type Channel = (typeof CHANNELS)[number];

export const REGIONS = ["EU", "US", "UK", "RU", "APAC", "OTHER"] as const;
export type Region = (typeof REGIONS)[number];

export type Decision = "allow" | "deny";

export type DenyReason =
  | "blocked_by_global_policy"
  | "user_disabled"
  | "default_disabled"
  | "quiet_hours";

export interface PreferenceKey {
  notificationType: NotificationType;
  channel: Channel;
}

export interface PreferenceEntry extends PreferenceKey {
  enabled: boolean;
  source: "user" | "default";
}

export interface QuietHours {
  startTime: string; // "HH:mm" (24h)
  endTime: string;   // "HH:mm" (24h), may wrap past midnight
  timezone: string;  // IANA tz, e.g. "Europe/Moscow"
}

export interface UserPreferences {
  userId: string;
  preferences: PreferenceEntry[];
  quietHours: QuietHours | null;
}

export interface GlobalPolicy {
  id: string;
  notificationType: NotificationType | null;
  channel: Channel | null;
  region: Region | null;
  action: Decision;
  description: string | null;
}

export interface EvaluationInput {
  userId: string;
  notificationType: NotificationType;
  channel: Channel;
  region: Region;
  datetime: Date;
}

export interface EvaluationResult {
  decision: Decision;
  reason: DenyReason | "allowed";
  details?: {
    matchedPolicyId?: string;
    quietHours?: QuietHours;
  };
}

export function isNotificationType(v: unknown): v is NotificationType {
  return typeof v === "string" && (NOTIFICATION_TYPES as readonly string[]).includes(v);
}
export function isChannel(v: unknown): v is Channel {
  return typeof v === "string" && (CHANNELS as readonly string[]).includes(v);
}
export function isRegion(v: unknown): v is Region {
  return typeof v === "string" && (REGIONS as readonly string[]).includes(v);
}
