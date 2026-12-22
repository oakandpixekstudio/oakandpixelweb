import { describe, expect, it } from "vitest";
import { compactRand, reportStats } from "@/_lib/report-stats";
import type { Client, Invoice, Project } from "@/_types";

const NOW = new Date("2026-12-22T10:00:00Z");
const client = (id: string, status: Client["status"], service = "Digital Presence"): Client => ({ id, name: id, initials: "X", service, status, contact: "", email: "", phone: "", industry: "", pipeline: 0, billed: 0 });
const project = (id: string, clientId: string, service: string, stage: Project["stage"], due: string): Project => ({ id, name: id, clientId, service, stage, progress: 0, due, manager: "", description: "" });
const invoice = (id: string, clientId: string, issueDate: string, amount: number, status: Invoice["status"] = "Sent", projectId?: string): Invoice =>
  ({ id, clientId, projectId, status, issueDate, dueDate: issueDate, taxRate: 0, items: [{ description: "Work", quantity: 1, unitPrice: amount }], paid: 0 });

describe("reportStats", () => {
  it("is empty and honest with no records", () => {
    const s = reportStats({ clients: [], projects: [], invoices: [] }, NOW);
    expect(s.revenueMtd).toBe(0);
    expect(s.revenueTrend).toBeUndefined();
    expect(s.services).toEqual([]);
    expect(s.activeClientPct).toBeNull();
    expect(s.onSchedulePct).toBeNull();
    expect(s.months).toHaveLength(6);
    expect(s.months.at(-1)?.m).toBe("Dec");
  });

  it("counts this month's issued invoices, not drafts, and compares with last month", () => {
    const invoices = [invoice("A", "c1", "05 Dec 2026", 12000), invoice("B", "c1", "10 Dec 2026", 3000, "Draft"), invoice("C", "c1", "20 Nov 2026", 10000)];
    const s = reportStats({ clients: [client("c1", "Active")], projects: [], invoices }, NOW);
    expect(s.revenueMtd).toBe(12000);
    expect(s.revenueTrend).toBe("+20%");
    expect(s.invoiced).toBe(22000);
    expect(s.months.at(-1)).toEqual({ m: "Dec", v: 12 });
    expect(s.months.at(-2)).toEqual({ m: "Nov", v: 10 });
  });

  it("shows a fall as a negative trend and wraps the year", () => {
    const s = reportStats({ clients: [], projects: [], invoices: [invoice("A", "c", "02 Jan 2027", 5000), invoice("B", "c", "15 Dec 2026", 10000)] }, new Date("2027-01-10T10:00:00Z"));
    expect(s.revenueTrend).toBe("-50%");
    expect(s.months.map(m => m.m)).toEqual(["Aug", "Sep", "Oct", "Nov", "Dec", "Jan"]);
  });

  it("splits revenue by the project's service, falling back to the client's", () => {
    const invoices = [invoice("A", "c1", "05 Dec 2026", 7500, "Sent", "p1"), invoice("B", "c1", "06 Dec 2026", 2500)];
    const s = reportStats({ clients: [client("c1", "Active", "Advisory")], projects: [project("p1", "c1", "Digital Experience", "In Progress", "30 Dec 2026")], invoices }, NOW);
    expect(s.services.map(x => [x.name, x.value])).toEqual([["Digital Experience", 75], ["Advisory", 25]]);
    expect(s.serviceTotal).toBe(10000);
  });

  it("works out active clients and projects on schedule", () => {
    const s = reportStats({
      clients: [client("a", "Active"), client("b", "Active"), client("c", "On Hold"), client("d", "Proposal")],
      projects: [project("1", "a", "x", "In Progress", "30 Dec 2026"), project("2", "a", "x", "To Do", "01 Dec 2026"), project("3", "a", "x", "Completed", "01 Nov 2026")],
      invoices: [],
    }, NOW);
    expect(s.activeClientPct).toBe(50);
    expect(s.onSchedulePct).toBe(50); // the completed project is ignored
    expect(s.insights[1].title).toBe("Projects running late");
  });
});

describe("compactRand", () => {
  it("shortens big amounts", () => {
    expect(compactRand(1240000)).toBe("R1.24m");
    expect(compactRand(640000)).toBe("R640k");
    expect(compactRand(950)).toBe("R950");
  });
});
