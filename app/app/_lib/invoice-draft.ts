import type { Client, Invoice, InvoiceItem, Project } from "@/_types";
import { displayDate } from "./crm-map";
import { serviceNamed, type Service } from "./services";

/** Where a new invoice starts: what we already know about the client, so nothing is typed twice. */
export type InvoiceDraft = { clientId: string; projectId: string; status: Invoice["status"]; taxRate: number; issueDate: string; dueDate: string; paid: number; items: InvoiceItem[] };

const BLANK_LINE: InvoiceItem = { description: "", quantity: 1, unitPrice: 0 };
/** The same wording the "Add from services…" menu uses, so both can be told apart from hand-typed lines. */
export const setupLabel = (service: Service) => `${service.name} (setup)`;
export const monthlyLabel = (service: Service) => `${service.name} (monthly)`;

/** Today in South Africa as "2026-12-22". */
export const todayInZa = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** An ISO date plus some days, as "22 Dec 2026" (the format the date pickers use). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1, d + days));
  return displayDate(at.toISOString().slice(0, 10));
}

/** Has this client already been billed this service's once-off setup (on any invoice, drafts included)? */
export const setupBilled = (clientId: string, service: Service, invoices: Invoice[]) =>
  invoices.some(i => i.clientId === clientId && i.items.some(x => x.description === setupLabel(service)));

/** What the client has been invoiced so far, for the note under the line items. */
export function billingNote(clientId: string, service: Service | undefined, invoices: Invoice[]): string | undefined {
  const mine = invoices.filter(i => i.clientId === clientId && i.status !== "Draft");
  const billed = mine.reduce((s, i) => s + i.items.reduce((t, x) => t + x.quantity * x.unitPrice, 0) * (1 + i.taxRate / 100), 0);
  const parts: string[] = [];
  if (mine.length) parts.push(`${mine.length} invoice${mine.length === 1 ? "" : "s"} sent so far, R${Math.round(billed).toLocaleString("en-ZA")} including VAT`);
  if (service?.setup && setupBilled(clientId, service, invoices)) parts.push("setup fee already billed");
  return parts.length ? `Already invoiced: ${parts.join("; ")}.` : undefined;
}

/**
 * The lines for a client's next invoice, taken from their service package: the setup fee (unless it has been billed
 * already) and the monthly fee. A client with no package, or a package with no fees, starts with one blank line.
 */
export function draftItems(client: Client | undefined, services: Service[], invoices: Invoice[]): InvoiceItem[] {
  const service = client ? serviceNamed(services, client.service) : undefined;
  if (!client || !service) return [{ ...BLANK_LINE }];
  const lines: InvoiceItem[] = [];
  if (service.setup > 0 && !setupBilled(client.id, service, invoices)) lines.push({ description: setupLabel(service), quantity: 1, unitPrice: service.setup });
  if (service.monthly > 0) lines.push({ description: monthlyLabel(service), quantity: 1, unitPrice: service.monthly });
  return lines.length ? lines : [{ ...BLANK_LINE }];
}

export function draftInvoice(clientId: string, ctx: { clients: Client[]; services: Service[]; invoices: Invoice[]; vat: number; termsDays: number; now?: Date }): InvoiceDraft {
  const client = ctx.clients.find(c => c.id === clientId);
  const issue = todayInZa(ctx.now);
  return { clientId, projectId: "", status: "Draft", taxRate: ctx.vat, issueDate: displayDate(issue), dueDate: addDays(issue, ctx.termsDays), paid: 0, items: draftItems(client, ctx.services, ctx.invoices) };
}

/** The projects an invoice for this client can be tied to. */
export const projectsForClient = (clientId: string, projects: Project[]) => projects.filter(p => p.clientId === clientId);

/** True when the lines are still what we filled in (or are all blank), so changing the client may replace them. */
export const untouched = (items: InvoiceItem[], auto: InvoiceItem[]) =>
  items.every(i => !i.description.trim() && !i.unitPrice) || JSON.stringify(items) === JSON.stringify(auto);
