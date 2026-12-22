import { describe, expect, it } from "vitest";
import { DEFAULT_STAGES, columnOf, isOpen, isWon, openValue, weightedValue, type Stage } from "@/_lib/pipeline";
import { draftsFor } from "@/_lib/crm-notify";
import type { Opportunity } from "@/_types";

const deal = (stage: string, value: number): Opportunity => ({ id: stage + value, clientId: "c", name: "d", service: "s", stage, value, owner: "KM" });
const custom: Stage[] = [
  { id: "a", name: "Intro call", probability: 20, color: "#000000" },
  { id: "b", name: "Quote sent", probability: 60, color: "#000000" },
  { id: "c", name: "Signed", probability: 100, color: "#000000", kind: "won" },
];

describe("stages from Settings", () => {
  it("treats the won kind as a win, and falls back on the name for old browser data", () => {
    expect(isWon(custom[2])).toBe(true);
    expect(isWon(custom[0])).toBe(false);
    expect(isWon({ id: "x", name: "Won", probability: 100, color: "#000000" })).toBe(true);
    expect(isWon(undefined)).toBe(false);
  });
  it("totals open value without the won stage, whatever it is called", () => {
    const deals = [deal("Intro call", 100), deal("Quote sent", 200), deal("Signed", 400)];
    expect(openValue(custom, deals)).toBe(300);
    expect(isOpen(custom, deals[2])).toBe(false);
  });
  it("weights each deal by its own stage's chance to close", () => {
    expect(weightedValue(custom, [deal("Intro call", 1000), deal("Quote sent", 1000), deal("Signed", 1000)])).toBe(200 + 600 + 1000);
    expect(weightedValue(custom, [deal("Gone", 1000)])).toBe(0);
  });
  it("puts a deal with an unknown stage in the first column", () => {
    expect(columnOf(custom, deal("Quote sent", 1))).toBe("Quote sent");
    expect(columnOf(custom, deal("Old name", 1))).toBe("Intro call");
  });
  it("starts with the five standard stages, the last being the win", () => {
    expect(DEFAULT_STAGES.map(s => s.name)).toEqual(["Lead", "Qualified", "Proposal", "Negotiation", "Won"]);
    expect(isWon(DEFAULT_STAGES[4])).toBe(true);
  });
});

describe("opportunity won notification", () => {
  const before = { stage: "Quote sent", name: "Site", value: 1000 }, after = { ...before, stage: "Signed" };
  it("fires when a deal enters a winning stage with any name", () => {
    expect(draftsFor("opportunities", before, after, "Acme", ["Signed"])).toHaveLength(1);
  });
  it("does not fire for other moves, or for a name that is not a winning stage", () => {
    expect(draftsFor("opportunities", before, after, "Acme", ["Won"])).toHaveLength(0);
    expect(draftsFor("opportunities", { ...before, stage: "Signed" }, after, "Acme", ["Signed"])).toHaveLength(0);
  });
  it("still defaults to Won", () => {
    expect(draftsFor("opportunities", { stage: "Negotiation" }, { stage: "Won", value: 5 }, "")).toHaveLength(1);
  });
});
