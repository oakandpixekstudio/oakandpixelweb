import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { defaultMessage, money, totals } from "@/_lib/invoice-math";
import { buildInvoicePdf, type InvoicePdfData } from "@/_lib/invoice-pdf";

const base: InvoicePdfData = {
  number: "INV-00428", status: "Sent", issueDate: "10 Nov 2026", dueDate: "24 Nov 2026", taxRate: 15, paid: 0,
  items: [{ description: "Website design and development", quantity: 1, unitPrice: 180000 }],
  client: { name: "Trellis Capital", contact: "Lerato Maseko", email: "lerato@trelliscapital.co.za" },
  org: { name: "Oak & Pixel Studio", address: "Randburg, Gauteng" }, banking: { holder: "Oak & Pixel Studio", reference: "Invoice number" }, footer: "Thank you.",
};

describe("invoice maths", () => {
  it("adds VAT and works out the balance", () => {
    expect(totals([{ description: "a", quantity: 2, unitPrice: 100 }, { description: "b", quantity: 1, unitPrice: 50 }], 15, 100)).toEqual({ subtotal: 250, vat: 37.5, total: 287.5, paid: 100, balance: 187.5 });
  });
  it("never shows a negative balance for an overpaid invoice", () => { expect(totals([{ description: "a", quantity: 1, unitPrice: 100 }], 0, 150).balance).toBe(0); });
  it("writes rand the South African way", () => {
    expect(money(1234.5)).toBe("R1 234,50");
    expect(money(0)).toBe("R0,00");
    expect(money(276000)).toBe("R276 000,00");
  });
  it("greets the contact by first name", () => {
    expect(defaultMessage("Lerato Maseko", "INV-1", "24 Nov 2026", 1150, "Oak & Pixel Studio")).toMatch(/^Hi Lerato,\n\nPlease find invoice INV-1 for R1 150,00 attached, due on 24 Nov 2026\./);
    expect(defaultMessage("", "INV-1", "x", 1, "Studio")).toMatch(/^Hi there,/);
  });
});

describe("buildInvoicePdf", () => {
  it("makes a one-page PDF with the invoice's title", async () => {
    const bytes = await buildInvoicePdf(base);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Invoice INV-00428");
  });
  it("does not fail on characters the PDF fonts cannot draw", async () => {
    await expect(buildInvoicePdf({ ...base, client: { name: "Ñandi’s Café 日本 🚀" }, items: [{ description: "Logo ✨ design", quantity: 1, unitPrice: 10 }] })).resolves.toBeInstanceOf(Uint8Array);
  });
  it("runs long invoices onto more pages", async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ description: `Line item number ${i + 1} with a reasonably long description of the work done`, quantity: 1, unitPrice: 100 }));
    expect((await PDFDocument.load(await buildInvoicePdf({ ...base, items }))).getPageCount()).toBeGreaterThan(1);
  });
});
