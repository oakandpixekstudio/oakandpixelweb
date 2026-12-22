import { describe, expect, it } from "vitest";
import { scheduleLabel, zonedInstant } from "@/_lib/crm-map";
import { isTransient, scheduleSchema, sendAt } from "@/_lib/crm-schedule";
import { DeliveryError } from "@/_lib/crm-invoice";

const mail = { requestId: "11111111-1111-4111-8111-111111111111", to: ["ada@example.com"], cc: [], bcc: [], subject: "Later", html: "<div>Hi</div>", attachments: [] };
const base = { id: "22222222-2222-4222-8222-222222222222", sendDate: "2026-12-24", sendTime: "09:00", mail };

describe("zonedInstant", () => {
  it("reads the wall clock in the workspace's zone (Johannesburg is UTC+2)", () => {
    expect(zonedInstant("2026-12-24", "09:00")?.toISOString()).toBe("2026-12-24T07:00:00.000Z");
    expect(zonedInstant("2026-12-24", "00:30")?.toISOString()).toBe("2026-12-23T22:30:00.000Z");
  });
  it("handles daylight saving in other zones", () => {
    expect(zonedInstant("2026-07-01", "09:00", "Europe/London")?.toISOString()).toBe("2026-07-01T08:00:00.000Z");
    expect(zonedInstant("2026-01-15", "09:00", "Europe/London")?.toISOString()).toBe("2026-01-15T09:00:00.000Z");
  });
  it("rejects dates and times that are not real", () => {
    expect(zonedInstant("2026-02-31", "09:00")).toBeNull();
    expect(zonedInstant("2026-12-24", "25:00")).toBeNull();
    expect(zonedInstant("24 Dec 2026", "09:00")).toBeNull();
    expect(zonedInstant("2026-12-24", "9am")).toBeNull();
  });
});

describe("sendAt", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  it("accepts a time in the future", () => { expect("at" in sendAt("2026-12-24", "09:00", now)).toBe(true); });
  it("refuses the past and the next minute", () => {
    expect(sendAt("2026-12-22", "08:00", now)).toEqual({ error: "Choose a time in the future." });
    expect(sendAt("2026-12-22", "12:00", now)).toEqual({ error: "Choose a time in the future." }); // 12:00 Johannesburg is 10:00Z
  });
  it("refuses more than a year ahead and nonsense", () => {
    expect(sendAt("2028-01-01", "09:00", now)).toEqual({ error: "Messages can be scheduled up to a year ahead." });
    expect(sendAt("2026-13-01", "09:00", now)).toEqual({ error: "That date or time is not valid." });
  });
});

describe("scheduleLabel", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  it("says Today for the same day and gives the date otherwise", () => {
    expect(scheduleLabel("2026-12-22T13:00:00Z", now)).toBe("Today 15:00");
    expect(scheduleLabel("2026-12-24T07:00:00Z", now)).toBe("24 Dec 09:00");
    expect(scheduleLabel("nope", now)).toBe("");
  });
});

describe("scheduleSchema", () => {
  it("accepts a normal request and a replaced draft", () => {
    expect(scheduleSchema.safeParse(base).success).toBe(true);
    expect(scheduleSchema.safeParse({ ...base, replaces: "33333333-3333-4333-8333-333333333333" }).success).toBe(true);
  });
  it("needs a date and time in the right shape and a valid message", () => {
    expect(scheduleSchema.safeParse({ ...base, sendDate: "24 Dec 2026" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, sendTime: "9am" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, mail: { ...mail, to: [] } }).success).toBe(false);
  });
});

describe("isTransient", () => {
  it("retries a busy or unreachable service but not a refusal", () => {
    expect(isTransient(new DeliveryError(503, "down"))).toBe(true);
    expect(isTransient(new DeliveryError(429, "slow down"))).toBe(true);
    expect(isTransient(new TypeError("fetch failed"))).toBe(true);
    expect(isTransient(new DeliveryError(422, "bad address"))).toBe(false);
  });
});
