import { DateTime } from "luxon";
import type { NotificationType, QuietHours } from "./types.js";

/**
 * Notification types that bypass quiet hours. Transactional and security
 * messages have SLA/safety implications (password resets, fraud alerts,
 * payment receipts) and should reach the user regardless of the window.
 */
const QUIET_HOURS_BYPASS: ReadonlySet<NotificationType> = new Set([
  "transactional",
  "security",
]);

export function shouldBypassQuietHours(type: NotificationType): boolean {
  return QUIET_HOURS_BYPASS.has(type);
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimeString(value: string): boolean {
  return TIME_RE.test(value);
}

export function isValidTimezone(tz: string): boolean {
  return DateTime.now().setZone(tz).isValid;
}

/**
 * Returns true when `at` falls inside the user's quiet-hours window.
 * Wrap-around (end <= start) is interpreted as crossing midnight, e.g.
 * 22:00 → 08:00 means "anything from 22:00 today until 08:00 tomorrow".
 *
 * Edge semantics: start is inclusive, end is exclusive. A window of
 * 22:00 → 08:00 covers 22:00:00 but releases at exactly 08:00:00.
 */
export function isWithinQuietHours(at: Date, qh: QuietHours): boolean {
  const local = DateTime.fromJSDate(at, { zone: qh.timezone });
  if (!local.isValid) {
    throw new Error(`Invalid timezone in quiet hours: ${qh.timezone}`);
  }

  const nowMin = local.hour * 60 + local.minute;
  const startMin = toMinutes(qh.startTime);
  const endMin = toMinutes(qh.endTime);

  if (startMin === endMin) {
    // Zero-length window — treat as disabled rather than "always".
    return false;
  }

  if (startMin < endMin) {
    // Same-day window, e.g. 09:00 → 17:00
    return nowMin >= startMin && nowMin < endMin;
  }
  // Wrap-around window, e.g. 22:00 → 08:00
  return nowMin >= startMin || nowMin < endMin;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":") as [string, string];
  return Number(h) * 60 + Number(m);
}
