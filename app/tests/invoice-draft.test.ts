import { describe, expect, it } from "vitest";
import { addDays, billingNote, draftInvoice, draftItems, setupBilled, todayInZa, untouched } from "@/_lib/invoice-draft";
import type { Service } from "@/_lib/services";
import type { Client, Invoice } from "@/_types";

const signature: Service = { id: "s1", name: "Signature Plan", description: "", setup: 8000, monthly: 1500, active: true, projects: [] };
const free: Service = { id: "s2", name: "Scoping Call", description: "", setup: 0, monthly: 0, active: true, projects: [] };
const client = (service: string): Client => ({ id: "c1", name: "GiantFuse", initials: "GF", service, status: "Active", contact: "", email: "", phone: "", industry: "", pipeline: 0, billed: 0 });
const invoice = (id: string, items: Invoice["items"], status: Invoice["status"] = "Sent"): Invoice => ({ id, clientId: "c1", status, issueDate: "01 Dec 2026", dueDate: "15 Dec 2026", taxRate: 15, paid: 0, items });
const setup = { description: "Signature Plan (setup)", quantity: 1, unitPrice: 8000 };

describe("draftItems", () => {
  it("adds the setup fee and the monthly fee for a client who has not been billed yet", () => {
    expect(draftItems(client("Signature Plan"), [signature], [])).toEqual([setup, { description: "Signature Plan (monthly)", quantity: 1, unitPrice: 1500 }]);
  });
  it("adds only the monthly fee once the setup fee has been billed", () => {
    expect(draftItems(client("Signature Plan"), [signature], [invoice("INV-1", [setup])])).toEqual([{ description: "Signature Plan (monthly)", quantity: 1, unitPrice: 1500 }]);
  });
  it("counts a draft invoice as billed, so the setup fee is never added twice", () => {
    expect(setupBilled("c1", signature, [invoice("INV-1", [setup], "Draft")])).toBe(true);
  });
  it("starts with one blank line when there is no package or it has no fees", () => {
    const blank = [{ description: "", quantity: 1, unitPrice: 0 }];
    expect(draftItems(client("Something else"), [signature], [])).toEqual(blank);
    expect(draftItems(client("Scoping Call"), [free], [])).toEqual(blank);
    expect(draftItems(undefined, [signature], [])).toEqual(blank);
  });
});

describe("draftInvoice", () => {
  const ctx = { clients: [client("Signature Plan")], services: [signature], invoices: [], vat: 15, termsDays: 14, now: new Date("2026-12-22T10:00:00Z") };
  it("fills the VAT from Settings, issues today and sets the due date from the payment terms", () => {
    const d = draftInvoice("c1", ctx);
    expect(d).toMatchObject({ clientId: "c1", projectId: "", status: "Draft", taxRate: 15, paid: 0, issueDate: "22 Dec 2026", dueDate: "05 Jan 2027" });
  });
  it("uses South African time for today", () => expect(todayInZa(new Date("2026-12-22T23:30:00Z"))).toBe("2026-12-23"));
  it("adds days across a month and year", () => expect(addDays("2026-12-22", 14)).toBe("05 Jan 2027"));
});

describe("billingNote", () => {
  it("says nothing for a client with no billing history", () => expect(billingNote("c1", signature, [])).toBeUndefined());
  it("summarises what has been sent, with VAT, and flags the setup fee", () => {
    const note = billingNote("c1", signature, [invoice("INV-1", [setup, { description: "x", quantity: 2, unitPrice: 1000 }])]);
    expect(note).toMatch(/^Already invoiced: 1 invoice sent so far, R11.500 including VAT; setup fee already billed\.$/);
  });
});

describe("untouched", () => {
  const auto = [setup];
  it("is true for blank lines and for the lines we filled in", () => {
    expect(untouched([{ description: "", quantity: 1, unitPrice: 0 }], auto)).toBe(true);
    expect(untouched(auto, auto)).toBe(true);
  });
  it("is false once the lines have been edited", () => expect(untouched([{ ...setup, unitPrice: 5000 }], auto)).toBe(false));
});
