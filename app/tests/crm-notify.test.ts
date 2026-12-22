import { describe, expect, it } from "vitest";
import { draftsFor, rand } from "@/_lib/crm-notify";

describe("notification rules", () => {
  it("welcomes a new client but not an edit", () => {
    expect(draftsFor("clients", undefined, { name: "Acme" }, "")).toMatchObject([{ type: "client", event: "client", title: "New client added", body: "Acme", href: "/clients" }]);
    expect(draftsFor("clients", { name: "Acme" }, { name: "Acme 2" }, "")).toEqual([]);
  });
  it("reports a project only when its stage changes", () => {
    expect(draftsFor("projects", { stage: "To Do", name: "Site" }, { stage: "In Review", name: "Site" }, "Mavena")).toMatchObject([{ title: "Project moved to In Review", body: "Site · Mavena", href: "/projects/board" }]);
    expect(draftsFor("projects", { stage: "To Do" }, { stage: "To Do" }, "")).toEqual([]);
    expect(draftsFor("projects", undefined, { stage: "Backlog" }, "")).toEqual([]);
  });
  it("celebrates a won opportunity once", () => {
    expect(draftsFor("opportunities", { stage: "Negotiation" }, { stage: "Won", value: 200000 }, "Aurelia")).toMatchObject([{ type: "pipeline", event: "proposal", title: "Opportunity won", body: "Aurelia · R200,000" }]);
    expect(draftsFor("opportunities", { stage: "Won" }, { stage: "Won", value: 1 }, "")).toEqual([]);
  });
  it("announces an invoice when it becomes paid or overdue", () => {
    expect(draftsFor("invoices", { status: "Sent" }, { invoice_number: "INV-9", status: "Paid", amount_paid: 276000 }, "Trellis")).toMatchObject([{ event: "paid", title: "Invoice INV-9 paid", body: "R276,000 received from Trellis", href: "/invoices/INV-9" }]);
    expect(draftsFor("invoices", { status: "Sent" }, { invoice_number: "INV-9", status: "Overdue" }, "Trellis")).toMatchObject([{ event: "overdue" }]);
    expect(draftsFor("invoices", { status: "Paid" }, { invoice_number: "INV-9", status: "Paid" }, "")).toEqual([]);
  });
  it("only notifies about new inbound emails", () => {
    const inbound = { direction: "inbound", folder: "Inbox", subject: "Hello", from_name: "Naledi" };
    expect(draftsFor("emails", undefined, inbound, "Trellis")).toMatchObject([{ type: "email", title: "New email from Trellis", body: "Hello" }]);
    expect(draftsFor("emails", undefined, { ...inbound, direction: "outbound", folder: "Sent" }, "")).toEqual([]);
    expect(draftsFor("emails", { folder: "Inbox" }, inbound, "")).toEqual([]);
  });
  it("formats rand amounts", () => { expect(rand(1234567.4)).toBe("R1,234,567"); });
});
