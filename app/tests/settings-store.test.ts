import { describe, expect, it } from "vitest";
import { payloadFor, remap } from "@/_lib/settings-store";
import { isSettingKey, parseSetting } from "@/_lib/crm-settings";

const svc = (id: string, name: string) => ({ id, name, description: "", setup: 0, monthly: 0, active: true });

describe("settings save payloads", () => {
  it("sends a whole value for single-record panels", () => {
    expect(payloadFor("email", undefined, { fromName: "A" })).toEqual({ body: { value: { fromName: "A" } }, empty: false });
  });
  it("sends only changed, removed and reordered list items", () => {
    const stored = [svc("a", "One"), svc("b", "Two"), svc("c", "Three")];
    const next = [svc("a", "One"), svc("b", "Two!"), svc("d", "Four")];
    expect(payloadFor("services", stored, next)).toEqual({ body: { upsert: [svc("b", "Two!"), svc("d", "Four")], remove: ["c"], order: ["a", "b", "d"] }, empty: false });
  });
  it("does nothing when nothing changed", () => {
    const stored = [svc("a", "One")];
    expect(payloadFor("services", stored, [svc("a", "One")]).empty).toBe(true);
  });
  it("notices a pure reorder", () => {
    const stored = [svc("a", "One"), svc("b", "Two")];
    const result = payloadFor("stages", [{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "a" }]);
    expect(result.empty).toBe(false);
    expect(payloadFor("services", stored, [stored[1], stored[0]]).body).toMatchObject({ upsert: [], remove: [], order: ["b", "a"] });
  });
  it("diffs integrations by key", () => {
    expect(payloadFor("integrations", { slack: "t1", xero: "t2" }, { slack: "t1", zapier: "t3" })).toEqual({ body: { upsert: { zapier: "t3" }, remove: ["xero"] }, empty: false });
  });
  it("swaps temporary ids for database ids", () => {
    expect(remap("services", [{ id: "s1700" }, { id: "real" }], { s1700: "uuid-1" })).toEqual([{ id: "uuid-1" }, { id: "real" }]);
  });
});

describe("settings validation", () => {
  it("knows the panels", () => {
    expect(isSettingKey("roles")).toBe(true);
    expect(isSettingKey("pg_catalog")).toBe(false);
  });
  it("rejects values the database would refuse", () => {
    const ok = { prefix: "PRJ", defaultStage: "Backlog", priority: "Medium", dueDays: 30, approval: true, timeTracking: false, autoArchive: true, archiveDays: 60, portal: false, statuses: ["To Do", "Completed"] };
    expect(parseSetting("project", { value: ok }).success).toBe(true);
    expect(parseSetting("project", { value: { ...ok, prefix: "TOO-LONG!" } }).success).toBe(false);
    expect(parseSetting("project", { value: { ...ok, dueDays: 0 } }).success).toBe(false);
    expect(parseSetting("services", { upsert: [], remove: [], order: [] }).success).toBe(true);
    expect(parseSetting("stages", { upsert: [{ id: "x", name: "X", probability: 50, color: "blue" }], remove: [], order: [] }).success).toBe(false);
  });
});
