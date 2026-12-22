import { z } from "zod";
import { DbError, db, eq } from "./crm-db";
import { invoiceFromRow, isUuid } from "./crm-map";
import { addAudit, loadSettings } from "./crm-settings";
import { patchEntity, upsertEntity, validId } from "./crm-service";
import { defaultMessage, totals } from "./invoice-math";
import { buildInvoicePdf, type InvoicePdfData } from "./invoice-pdf";

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Raised when RESEND_API_KEY is not set, so the route can say "email is not set up" instead of "server error". */
export class EmailNotConfiguredError extends Error { constructor() { super("email-not-configured"); } }
/** Raised when the email service refuses the message. `reason` is its own wording and is safe to show the team. */
export class DeliveryError extends Error { constructor(readonly status: number, readonly reason: string) { super(reason); } }

export type InvoiceBundle = { pdf: InvoicePdfData; recipient: string; clientId: string; projectId?: string; status: string; settings: Record<string, unknown> };

/** Everything the PDF and the email need, read from the database. Returns null if the invoice does not exist. */
export async function loadInvoiceBundle(number: string): Promise<InvoiceBundle | null> {
  if (!validId("invoices", number)) return null;
  const row = (await db.select("invoices", { invoice_number: eq(number), limit: "1" }))[0];
  if (!row) return null;
  const [items, clients, projects, settings] = await Promise.all([
    db.select("invoice_items", { invoice_id: eq(str(row.id)) }),
    isUuid(str(row.client_id)) ? db.select("clients", { id: eq(str(row.client_id)), limit: "1" }) : Promise.resolve([] as Row[]),
    isUuid(str(row.project_id)) ? db.select("projects", { id: eq(str(row.project_id)), select: "service", limit: "1" }) : Promise.resolve([] as Row[]),
    loadSettings(),
  ]);
  const invoice = invoiceFromRow(row, items), client = clients[0] ?? {};
  const org = obj(settings.organisation), bank = obj(settings.invoicing);
  const pdf: InvoicePdfData = {
    number: invoice.id, status: invoice.status, issueDate: invoice.issueDate, dueDate: invoice.dueDate, taxRate: invoice.taxRate, paid: invoice.paid, items: invoice.items,
    service: str(projects[0]?.service) || undefined,
    client: { name: str(client.name) || "Client", contact: str(client.contact_name) || undefined, email: str(client.contact_email) || undefined, phone: str(client.contact_phone) || undefined },
    org: { name: str(org.name) || "Oak & Pixel Studio", address: str(org.address), email: str(org.email), phone: str(org.phone), vat: str(org.vat), registration: str(org.registration) },
    banking: { holder: str(bank.holder), bank: str(bank.bank), account: str(bank.account), branch: str(bank.branch), accountType: str(bank.accountType), reference: str(bank.reference) },
    footer: str(bank.footer) || undefined,
  };
  return { pdf, recipient: str(client.contact_email), clientId: str(row.client_id), projectId: isUuid(str(row.project_id)) ? str(row.project_id) : undefined, status: invoice.status, settings };
}

export const sendSchema = z.object({
  to: z.array(z.string().trim().email().max(200)).min(1, "Add at least one email address.").max(5, "Send to at most five addresses."),
  message: z.string().max(3000).default(""),
  /** One id per open dialog. It is the email service's idempotency key, so a double click sends once. */
  requestId: z.string().uuid(),
});

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type ResendInput = { from: string; to: string[]; bcc?: string[]; replyTo?: string; subject: string; message: string; filename: string; pdfBase64: string };
/** The request body for Resend's POST /emails. Pure, so it can be tested without sending anything. */
export function resendPayload(i: ResendInput) {
  const paragraphs = i.message.trim().split(/\n{2,}/).filter(Boolean).map(p => `<p style="margin:0 0 14px">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  return {
    from: i.from, to: i.to, ...(i.bcc?.length ? { bcc: i.bcc } : {}), ...(i.replyTo ? { reply_to: i.replyTo } : {}), subject: i.subject,
    text: i.message.trim(), html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1a1f21">${paragraphs}</div>`,
    attachments: [{ filename: i.filename, content: i.pdfBase64 }],
  };
}

/** Email the invoice as a PDF. Returns what changed so the screen can refresh. */
export async function sendInvoice(number: string, input: z.infer<typeof sendSchema>): Promise<{ sent: true; status: string; warning?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new EmailNotConfiguredError();
  const bundle = await loadInvoiceBundle(number);
  if (!bundle) throw new DbError(404, "Invoice not found");

  const email = obj(bundle.settings.email), org = bundle.pdf.org.name;
  const fromAddress = str(email.fromEmail) || str(bundle.pdf.org.email);
  if (!fromAddress) throw new DeliveryError(422, "Set a sending address under Settings → Email first.");
  const filename = `${number}.pdf`;
  const pdf = await buildInvoicePdf(bundle.pdf);
  const payload = resendPayload({
    from: `${str(email.fromName) || org} <${fromAddress}>`, to: input.to, replyTo: str(email.replyTo) || undefined,
    bcc: email.bccSelf === true ? [fromAddress] : undefined, subject: `Invoice ${number} from ${org}`,
    message: input.message || defaultMessage(bundle.pdf.client.contact ?? "", number, bundle.pdf.dueDate, totals(bundle.pdf.items, bundle.pdf.taxRate, bundle.pdf.paid).total, org),
    filename, pdfBase64: Buffer.from(pdf).toString("base64"),
  });

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `invoice-send-${input.requestId}` },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => ({}))) as { message?: string };
    console.error("[crm] invoice email refused", response.status, detail.message);
    throw new DeliveryError(response.status, (detail.message || "The email service refused the message.").slice(0, 240));
  }

  // The email is out. Record it, but never report a failure to the person if only the bookkeeping fails.
  const problems: string[] = [];
  const when = new Date();
  try {
    if (bundle.status === "Draft") await patchEntity("invoices", number, { status: "Sent" });
  } catch (error) { console.error("[crm] could not mark invoice sent", error); problems.push("the invoice could not be marked as Sent"); }
  try {
    await upsertEntity("emails", {
      id: crypto.randomUUID(), clientId: bundle.clientId, projectId: bundle.projectId, folder: "Sent", from: str(email.fromName) || org,
      subject: payload.subject, preview: payload.text.slice(0, 120), body: payload.text, time: when.toISOString(), to: input.to, attachments: [filename],
    });
  } catch (error) { console.error("[crm] could not save the sent email", error); problems.push("it could not be saved to Sent"); }
  try { await addAudit({ area: "Invoices", action: `Emailed ${number} to ${input.to.join(", ")}` }); } catch (error) { console.error("[crm] audit skipped", error); }

  return { sent: true, status: bundle.status === "Draft" && !problems.length ? "Sent" : bundle.status, ...(problems.length ? { warning: `The email was delivered, but ${problems.join(" and ")}.` } : {}) };
}
