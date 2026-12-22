import { describe, expect, it } from "vitest";
import { localDate } from "@/_lib/crm-jobs";

describe("localDate", () => {
  it("uses Johannesburg's calendar, not UTC's", () => {
    expect(localDate(new Date("2026-12-22T23:30:00Z"))).toBe("2026-12-23"); // already past midnight in SAST
    expect(localDate(new Date("2026-12-22T21:30:00Z"))).toBe("2026-12-22");
  });
  it("adds days", () => {
    expect(localDate(new Date("2026-12-31T10:00:00Z"), 1)).toBe("2027-01-01");
  });
});
