import { describe, expect, it } from "vitest";
import { isWithinQuietHours } from "../src/domain/quietHours.js";

describe("isWithinQuietHours", () => {
  it("same-day window: inclusive start, exclusive end", () => {
    const qh = { startTime: "09:00", endTime: "17:00", timezone: "UTC" };
    expect(isWithinQuietHours(new Date("2026-05-21T09:00:00Z"), qh)).toBe(true);
    expect(isWithinQuietHours(new Date("2026-05-21T16:59:00Z"), qh)).toBe(true);
    expect(isWithinQuietHours(new Date("2026-05-21T17:00:00Z"), qh)).toBe(false);
    expect(isWithinQuietHours(new Date("2026-05-21T08:59:00Z"), qh)).toBe(false);
  });

  it("wrap-around window crosses midnight", () => {
    const qh = { startTime: "22:00", endTime: "08:00", timezone: "UTC" };
    expect(isWithinQuietHours(new Date("2026-05-21T22:00:00Z"), qh)).toBe(true);
    expect(isWithinQuietHours(new Date("2026-05-21T23:30:00Z"), qh)).toBe(true);
    expect(isWithinQuietHours(new Date("2026-05-22T03:00:00Z"), qh)).toBe(true);
    expect(isWithinQuietHours(new Date("2026-05-22T07:59:00Z"), qh)).toBe(true);
    expect(isWithinQuietHours(new Date("2026-05-22T08:00:00Z"), qh)).toBe(false);
    expect(isWithinQuietHours(new Date("2026-05-21T21:59:00Z"), qh)).toBe(false);
  });

  it("zero-length window is treated as disabled", () => {
    const qh = { startTime: "08:00", endTime: "08:00", timezone: "UTC" };
    expect(isWithinQuietHours(new Date("2026-05-21T08:00:00Z"), qh)).toBe(false);
  });

  it("respects DST transitions via IANA timezones", () => {
    // Europe/Berlin: on 2026-03-29 02:00 → 03:00 (DST starts).
    // Window 01:30 → 03:30 in Berlin local time. 01:45 Berlin = 00:45 UTC.
    const qh = {
      startTime: "01:30",
      endTime: "03:30",
      timezone: "Europe/Berlin",
    };
    // 00:45 UTC = 01:45 Berlin (pre-DST, in window)
    expect(isWithinQuietHours(new Date("2026-03-29T00:45:00Z"), qh)).toBe(true);
    // 01:45 UTC = 03:45 Berlin (post-DST, outside window)
    expect(isWithinQuietHours(new Date("2026-03-29T01:45:00Z"), qh)).toBe(false);
  });
});
