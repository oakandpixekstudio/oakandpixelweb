import { describe, expect, it } from "vitest";
import { bodySchema, isActivityScope, isNoteScope, labelSchema, paymentSchema, subtaskPatchSchema } from "@/_lib/crm-related";
import { formatWhen } from "@/_features/related-tabs";

describe("note and comment input", () => {
  it("trims and refuses empty text", () => {
    expect(bodySchema.parse({ body: "  hello  " }).body).toBe("hello");
    expect(bodySchema.safeParse({ body: "   " }).success).toBe(false);
    expect(labelSchema.safeParse({ label: "" }).success).toBe(false);
  });
  it("only accepts known record types", () => {
    expect(isNoteScope("client") && isNoteScope("project") && isNoteScope("invoice")).toBe(true);
    expect(isNoteScope("task")).toBe(false);
    expect(isActivityScope("task")).toBe(true);
    expect(isActivityScope("email")).toBe(false);
  });
  it("lets a subtask be ticked or renamed, but not renamed to nothing", () => {
    expect(subtaskPatchSchema.safeParse({ done: true }).success).toBe(true);
    expect(subtaskPatchSchema.safeParse({ label: "" }).success).toBe(false);
  });
});

describe("paymentSchema", () => {
  it("needs a positive amount and defaults the method", () => {
    expect(paymentSchema.parse({ amount: 500 })).toEqual({ amount: 500, method: "EFT", reference: "" });
    expect(paymentSchema.safeParse({ amount: 0 }).success).toBe(false);
    expect(paymentSchema.safeParse({ amount: -5 }).success).toBe(false);
  });
  it("checks the method and the date", () => {
    expect(paymentSchema.safeParse({ amount: 1, method: "Bitcoin" }).success).toBe(false);
    expect(paymentSchema.safeParse({ amount: 1, receivedAt: "22/12/2026" }).success).toBe(false);
    expect(paymentSchema.safeParse({ amount: 1, receivedAt: "2026-12-22" }).success).toBe(true);
  });
});

describe("formatWhen", () => {
  it("writes Johannesburg time", () => { expect(formatWhen("2026-12-22T13:05:00Z")).toBe("22 Dec 2026, 15:05"); });
  it("copes with nonsense", () => { expect(formatWhen("not a date")).toBe(""); });
});
