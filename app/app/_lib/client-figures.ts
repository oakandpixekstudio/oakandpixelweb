import type { Client, Invoice, Opportunity } from "@/_types";

/** An invoice's total including VAT. */
export const invoiceTotal = (i: Pick<Invoice, "items" | "taxRate">) => i.items.reduce((s, x) => s + x.quantity * x.unitPrice, 0) * (1 + i.taxRate / 100);

const closed = (stage: string) => /^(won|lost)$/i.test(stage.trim());

/**
 * A client's money, worked out from their real records:
 * - pipeline: the value of their open opportunities (not Won or Lost)
 * - billed: everything invoiced to them, drafts excluded
 * - paid / outstanding: what has been received and what is still owed on those invoices
 */
export function clientFigures(clientId: string, opportunities: Pick<Opportunity, "clientId" | "stage" | "value">[], invoices: Pick<Invoice, "clientId" | "status" | "items" | "taxRate" | "paid">[]) {
  const pipeline = opportunities.filter(o => o.clientId === clientId && !closed(o.stage)).reduce((s, o) => s + (Number(o.value) || 0), 0);
  const sent = invoices.filter(i => i.clientId === clientId && i.status !== "Draft");
  const billed = Math.round(sent.reduce((s, i) => s + invoiceTotal(i), 0));
  const paid = Math.round(sent.reduce((s, i) => s + Math.min(Number(i.paid) || 0, invoiceTotal(i)), 0));
  return { pipeline: Math.round(pipeline), billed, paid, outstanding: Math.max(0, billed - paid) };
}

/** The same clients with pipeline and billed filled in from their opportunities and invoices. */
export const withClientFigures = (clients: Client[], opportunities: Opportunity[], invoices: Invoice[]): Client[] =>
  clients.map(c => { const f = clientFigures(c.id, opportunities, invoices); return { ...c, pipeline: f.pipeline, billed: f.billed }; });
