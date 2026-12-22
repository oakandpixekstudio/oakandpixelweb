import { describe, expect, it } from "vitest";
import { clientToRow, displayDate, emailFromRow, emailToRow, invoiceFromRow, invoiceItemRows, invoiceToRow, isoDate, mailTime, projectToRow, relativeTime, taskToRow } from "@/_lib/crm-map";

describe("dates", () => {
  it("round-trips the display format", () => {
    expect(isoDate("03 Nov 2026")).toBe("2026-11-03");
    expect(displayDate("2026-11-03")).toBe("03 Nov 2026");
    expect(displayDate("2026-11-03T08:00:00+00:00")).toBe("03 Nov 2026");
    expect(isoDate("3 nov 2026")).toBe("2026-11-03");
  });
  it("rejects text that is not a date", () => {
    expect(isoDate("")).toBeNull();
    expect(isoDate("Just now")).toBeNull();
    expect(isoDate("31 Foo 2026")).toBeNull();
  });
  it("shows mail times the way the inbox does (Johannesburg time)", () => {
    const now = new Date("2026-11-17T13:00:00Z"); // 15:00 in Johannesburg
    expect(mailTime("2026-11-17T12:21:00Z", now)).toBe("14:21");
    expect(mailTime("2026-11-16T10:00:00Z", now)).toBe("Yesterday");
    expect(mailTime("2026-11-10T10:00:00Z", now)).toBe("10 Nov");
  });
  it("describes notification age", () => {
    const now = new Date("2026-11-17T13:00:00Z");
    expect(relativeTime("2026-11-17T12:59:30Z", now)).toBe("Just now");
    expect(relativeTime("2026-11-17T12:55:00Z", now)).toBe("5 minutes ago");
    expect(relativeTime("2026-11-17T10:00:00Z", now)).toBe("3 hours ago");
  });
});

describe("UI -> row", () => {
  it("only includes the fields that were provided, so a patch stays a patch", () => {
    expect(projectToRow({ stage: "In Review" })).toEqual({ stage: "In Review" });
    expect(taskToRow({ status: "Completed", progress: 100 })).toEqual({ status: "Completed", progress: 100 });
  });
  it("converts display dates and leaves unparseable ones null", () => {
    expect(projectToRow({ due: "24 Nov 2026", start: "" })).toEqual({ due_date: "2026-11-24", start_date: null });
  });
  it("maps client contact fields to the mirrored columns", () => {
    expect(clientToRow({ contact: "Lerato", email: "l@x.co", phone: "1" })).toEqual({ contact_name: "Lerato", contact_email: "l@x.co", contact_phone: "1" });
  });
  it("calculates invoice totals from the items", () => {
    const row = invoiceToRow({ id: "INV-1", taxRate: 15, items: [{ description: "a", quantity: 2, unitPrice: 100 }, { description: "b", quantity: 1, unitPrice: 50 }] });
    expect(row).toMatchObject({ invoice_number: "INV-1", subtotal: 250, tax_total: 37.5, grand_total: 287.5 });
  });
  it("numbers invoice lines from 1 and repairs blank descriptions and quantities", () => {
    expect(invoiceItemRows("x", [{ description: " ", quantity: 0, unitPrice: 5 }])).toEqual([{ invoice_id: "x", position: 1, description: "Item", quantity: 1, unit_price: 5 }]);
  });
  it("stores an unlinked email's client as null and picks direction from the folder", () => {
    expect(emailToRow({ clientId: "", folder: "Sent" })).toMatchObject({ client_id: null, folder: "Sent", direction: "outbound" });
    expect(emailToRow({ folder: "Inbox" })).toMatchObject({ direction: "inbound" });
  });
});

describe("row -> UI", () => {
  it("keys invoices by number and orders their items", () => {
    const invoice = invoiceFromRow({ id: "u", invoice_number: "INV-00428", client_id: "c", status: "Paid", issue_date: "2026-11-10", due_date: "2026-11-17", tax_rate: "15.00", amount_paid: "276000.00" },
      [{ position: 2, description: "b", quantity: "1.000", unit_price: "20.00" }, { position: 1, description: "a", quantity: "1.000", unit_price: "10.00" }]);
    expect(invoice).toMatchObject({ id: "INV-00428", issueDate: "10 Nov 2026", taxRate: 15, paid: 276000 });
    expect(invoice.items.map(i => i.description)).toEqual(["a", "b"]);
  });
  it("omits empty optional email fields", () => {
    const email = emailFromRow({ id: "e", client_id: null, folder: "Inbox", from_name: "A", subject: "S", preview: "p", body_text: "b", unread: false, starred: true, to_addresses: [], received_at: "2026-11-17T12:21:00Z" });
    expect(email).toMatchObject({ clientId: "", starred: true });
    expect(email).not.toHaveProperty("unread");
    expect(email).not.toHaveProperty("to");
  });
});
