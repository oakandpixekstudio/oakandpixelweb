import type { AppNotification, AppSignature, Client, ClientContact, EmailMessage, Invoice, Opportunity, Project, Task, Template } from "@/_types";

/**
 * Pure translation between the UI's models (app/_types) and the `crm` schema rows
 * (migrations/027). No network here, so it is unit-tested on its own.
 * The UI keeps its display strings ("03 Nov 2026", "14:21"); the database keeps real dates.
 */

type Row = Record<string, unknown>;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TZ = "Africa/Johannesburg";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : v == null ? fallback : String(v));
const num = (v: unknown, fallback = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };

/** "2026-11-03" or an ISO timestamp -> "03 Nov 2026". */
export function displayDate(value: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(value));
  return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1] ?? "???"} ${m[1]}` : "";
}
/** "03 Nov 2026" (or an ISO date) -> "2026-11-03", or null when it is not a date. */
export function isoDate(value: unknown): string | null {
  const text = str(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const m = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/.exec(text);
  if (!m) return null;
  const month = MONTHS.findIndex(name => name.toLowerCase() === m[2].toLowerCase());
  return month < 0 ? null : `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
const localParts = (date: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date).map(x => [x.type, x.value]));
  return { y: p.year, mo: Number(p.month), d: p.day, hm: `${p.hour === "24" ? "00" : p.hour}:${p.minute}`, key: `${p.year}-${p.month}-${p.day}` };
};
/** The moment a wall-clock date and time ("2026-12-24", "09:00") fall on in the workspace's time zone. Null if either is not real. */
export function zonedInstant(date: string, time: string, tz = TZ): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const [y, mo, day, h, mi] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  const guess = Date.UTC(y, mo - 1, day, h, mi);
  const check = new Date(guess);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== day || h > 23 || mi > 59) return null;
  const offsetAt = (ms: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) === 24 ? 0 : Number(p.hour), Number(p.minute)) - ms;
  };
  return new Date(guess - offsetAt(guess - offsetAt(guess)));
}
/** When a scheduled message will go: "Today 15:00" or "24 Dec 09:00". */
export function scheduleLabel(value: unknown, now = new Date()): string {
  const at = new Date(str(value)); if (Number.isNaN(at.getTime())) return "";
  const a = localParts(at);
  return a.key === localParts(now).key ? `Today ${a.hm}` : `${a.d} ${MONTHS[a.mo - 1]} ${a.hm}`;
}
/** A timestamp as the inbox shows it: "14:21" today, "Yesterday", else "16 Nov". */
export function mailTime(value: unknown, now = new Date()): string {
  const at = new Date(str(value)); if (Number.isNaN(at.getTime())) return "";
  const a = localParts(at), today = localParts(now), yesterday = localParts(new Date(now.getTime() - 86_400_000));
  return a.key === today.key ? a.hm : a.key === yesterday.key ? "Yesterday" : `${a.d} ${MONTHS[a.mo - 1]}`;
}
/** A timestamp as the bell shows it: "5 minutes ago", "3 hours ago", "Yesterday", else "16 Nov". */
export function relativeTime(value: unknown, now = new Date()): string {
  const at = new Date(str(value)); if (Number.isNaN(at.getTime())) return "";
  const mins = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  if (mins < 24 * 60 && localParts(at).key === localParts(now).key) { const h = Math.floor(mins / 60); return `${h} hour${h === 1 ? "" : "s"} ago`; }
  return mailTime(value, now);
}

// ---- rows -> UI ------------------------------------------------------------------------------

export function clientFromRow(r: Row, contacts: Row[] = []): Client {
  const list: ClientContact[] = contacts.map(c => ({ id: str(c.id), name: str(c.name), role: str(c.role), email: str(c.email), phone: str(c.phone), primary: c.is_primary === true }));
  return {
    id: str(r.id), name: str(r.name), initials: str(r.initials), service: str(r.service), status: str(r.status, "Active") as Client["status"],
    contact: str(r.contact_name), email: str(r.contact_email), phone: str(r.contact_phone), industry: str(r.industry),
    pipeline: num(r.pipeline_value), billed: num(r.billed_total), since: displayDate(r.client_since) || undefined, ...(list.length ? { contacts: list } : {}),
  };
}
export const projectFromRow = (r: Row): Project => ({
  id: str(r.id), name: str(r.name), clientId: str(r.client_id), service: str(r.service), stage: str(r.stage, "Backlog") as Project["stage"], progress: num(r.progress),
  due: displayDate(r.due_date), start: displayDate(r.start_date) || undefined, manager: str(r.manager), description: str(r.description), ...(r.code ? { code: str(r.code) } : {}),
});
export const opportunityFromRow = (r: Row): Opportunity => ({
  id: str(r.id), clientId: str(r.client_id), name: str(r.name), service: str(r.service), stage: str(r.stage, "Lead") as Opportunity["stage"], value: num(r.value), owner: str(r.owner_initials),
});
export const taskFromRow = (r: Row): Task => ({
  id: str(r.id), title: str(r.title), projectId: str(r.project_id), assignee: str(r.assignee_initials), priority: str(r.priority, "Medium") as Task["priority"],
  status: str(r.status, "To Do") as Task["status"], due: displayDate(r.due_date), progress: num(r.progress), description: str(r.description),
});
export const templateFromRow = (r: Row): Template => ({ id: str(r.id), name: str(r.name), type: str(r.type, "Email"), service: str(r.service, "All Services"), updated: displayDate(r.updated_at), body: str(r.body) });
export const invoiceFromRow = (r: Row, items: Row[] = []): Invoice => ({
  id: str(r.invoice_number), clientId: str(r.client_id), projectId: r.project_id ? str(r.project_id) : undefined, status: str(r.status, "Draft") as Invoice["status"],
  issueDate: displayDate(r.issue_date), dueDate: displayDate(r.due_date), taxRate: num(r.tax_rate, 15), paid: num(r.amount_paid),
  items: [...items].sort((a, b) => num(a.position) - num(b.position)).map(i => ({ description: str(i.description), quantity: num(i.quantity, 1), unitPrice: num(i.unit_price) })),
});
export function emailFromRow(r: Row, attachments: string[] = [], attachmentIds: string[] = []): EmailMessage {
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const to = list(r.to_addresses), cc = list(r.cc_addresses), bcc = list(r.bcc_addresses);
  const stamp = r.folder === "Sent" ? r.sent_at : r.received_at;
  return {
    id: str(r.id), clientId: str(r.client_id), projectId: r.project_id ? str(r.project_id) : undefined, folder: str(r.folder, "Inbox"), from: str(r.from_name) || str(r.from_address),
    subject: str(r.subject), preview: str(r.preview), body: str(r.body_text), time: r.folder === "Scheduled" && r.scheduled_for ? scheduleLabel(r.scheduled_for) : mailTime(stamp ?? r.created_at),
    ...(r.unread ? { unread: true } : {}), ...(r.starred ? { starred: true } : {}), ...(attachments.length ? { attachments } : {}), ...(attachmentIds.some(Boolean) ? { attachmentIds } : {}), ...(r.from_address ? { fromAddress: str(r.from_address) } : {}),
    ...(r.body_html ? { html: str(r.body_html) } : {}), ...(to.length ? { to } : {}), ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}), ...(r.scheduled_for ? { scheduledFor: str(r.scheduled_for) } : {}),
  };
}
export const notificationFromRow = (r: Row): AppNotification => ({
  id: str(r.id), type: str(r.type, "client") as AppNotification["type"], title: str(r.title), body: str(r.body), time: relativeTime(r.created_at), href: str(r.href, "/overview"), read: r.read_at != null,
});
export const signatureFromRow = (r: Row): AppSignature => ({ html: str(r.html), enabled: r.enabled !== false, ...(r.banner_path ? { banner: str(r.banner_path) } : {}) });

// ---- UI -> rows ------------------------------------------------------------------------------
// Each takes a (possibly partial) UI object and returns only the columns that were provided,
// so the same function serves a full upsert and a one-field PATCH such as a board move.

type Put = (row: Row, column: string, value: unknown) => void;
const put: Put = (row, column, value) => { if (value !== undefined) row[column] = value; };
const dateOrNull = (v: unknown) => (v === undefined ? undefined : isoDate(v));

export function clientToRow(c: Partial<Client>): Row {
  const r: Row = {};
  put(r, "name", c.name); put(r, "initials", c.initials); put(r, "service", c.service); put(r, "status", c.status); put(r, "industry", c.industry);
  put(r, "contact_name", c.contact); put(r, "contact_email", c.email); put(r, "contact_phone", c.phone); put(r, "pipeline_value", c.pipeline); put(r, "billed_total", c.billed);
  const since = dateOrNull(c.since); if (since) r.client_since = since;
  return r;
}
export function projectToRow(p: Partial<Project>): Row {
  const r: Row = {};
  put(r, "name", p.name); put(r, "client_id", p.clientId); put(r, "service", p.service); put(r, "stage", p.stage); put(r, "progress", p.progress);
  put(r, "due_date", dateOrNull(p.due)); put(r, "start_date", dateOrNull(p.start)); put(r, "manager", p.manager); put(r, "description", p.description);
  return r;
}
export function opportunityToRow(o: Partial<Opportunity>): Row {
  const r: Row = {};
  put(r, "client_id", o.clientId); put(r, "name", o.name); put(r, "service", o.service); put(r, "stage", o.stage); put(r, "value", o.value); put(r, "owner_initials", o.owner);
  return r;
}
export function taskToRow(t: Partial<Task>): Row {
  const r: Row = {};
  put(r, "project_id", t.projectId); put(r, "title", t.title); put(r, "description", t.description); put(r, "assignee_initials", t.assignee); put(r, "priority", t.priority);
  put(r, "status", t.status); put(r, "due_date", dateOrNull(t.due)); put(r, "progress", t.progress);
  return r;
}
export function templateToRow(t: Partial<Template>): Row {
  const r: Row = {};
  put(r, "name", t.name); put(r, "type", t.type); put(r, "service", t.service); put(r, "body", t.body);
  return r;
}
export function invoiceToRow(i: Partial<Invoice>): Row {
  const r: Row = {};
  put(r, "invoice_number", i.id); put(r, "client_id", i.clientId); put(r, "project_id", i.projectId === undefined ? undefined : i.projectId || null); put(r, "status", i.status);
  const issue = dateOrNull(i.issueDate); if (issue) r.issue_date = issue;
  const due = dateOrNull(i.dueDate); if (due) r.due_date = due;
  put(r, "tax_rate", i.taxRate); put(r, "amount_paid", i.paid);
  if (i.items) {
    const subtotal = Math.round(i.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100) / 100;
    const rate = i.taxRate ?? 15, tax = Math.round(subtotal * rate) / 100;
    r.subtotal = subtotal; r.tax_total = tax; r.grand_total = Math.round((subtotal + tax) * 100) / 100;
  }
  return r;
}
export const invoiceItemRows = (invoiceId: string, items: Invoice["items"]): Row[] =>
  items.map((item, index) => ({ invoice_id: invoiceId, position: index + 1, description: item.description.trim() || "Item", quantity: item.quantity > 0 ? item.quantity : 1, unit_price: Math.max(0, item.unitPrice) }));

export function emailToRow(e: Partial<EmailMessage>): Row {
  const r: Row = {};
  const clean = (v: string | undefined) => (v ? v : null);
  put(r, "client_id", e.clientId === undefined ? undefined : clean(e.clientId)); put(r, "project_id", e.projectId === undefined ? undefined : clean(e.projectId));
  if (e.folder !== undefined) { r.folder = e.folder; r.direction = e.folder === "Inbox" || e.folder === "Junk" || e.folder === "Archive" || e.folder === "Trash" ? "inbound" : "outbound"; }
  if (e.from !== undefined) { r.from_name = e.from; r.from_address = e.fromAddress ?? ""; }
  put(r, "subject", e.subject); put(r, "preview", e.preview); put(r, "body_text", e.body); put(r, "body_html", e.html);
  put(r, "unread", e.unread === undefined ? undefined : Boolean(e.unread)); put(r, "starred", e.starred === undefined ? undefined : Boolean(e.starred));
  put(r, "to_addresses", e.to); put(r, "cc_addresses", e.cc); put(r, "bcc_addresses", e.bcc); put(r, "scheduled_for", e.scheduledFor === undefined ? undefined : e.scheduledFor || null);
  return r;
}
