import { db } from "./crm-db";
import { relativeTime } from "./crm-map";

/**
 * The Overview "Recent Activity" feed: the latest things that happened in the workspace, newest first.
 * It merges the activity log (clients, projects, tasks, deals, emails, files) with invoice events
 * (created, status changes, payments), and names the record each one is about.
 */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

export type FeedItem = { id: string; title: string; subject: string; time: string };

const titleCase = (s: string) => s.replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
/** The part after the last "to": "Moved from To Do to In Progress" -> "In Progress". */
const target = (summary: string) => /\bto (.+)$/.exec(summary)?.[1] ?? "";

/** A short headline for one event. `entity` is a record type or "invoice". */
export function headline(entity: string, event: string, summary: string): string {
  if (event === "file_added" || event === "file_removed") return summary || titleCase(event);
  if (entity === "email" && event === "created") return summary || "Email drafted";
  if (event === "created") {
    return ({ client: "New client added", project: "Project created", task: "Task created", opportunity: "Opportunity added", invoice: "Invoice created" } as Record<string, string>)[entity] ?? titleCase(event);
  }
  if (event === "payment_recorded") return "Payment received";
  if (event === "payment_voided") return "Payment reversed";
  if (event === "status_changed") {
    const to = target(summary);
    if (!to) return summary || "Status changed";
    return ({ client: `Client status: ${to}`, project: `Project moved to ${to}`, task: `Task marked ${to}`, opportunity: `Deal moved to ${to}`, invoice: `Invoice marked ${to}` } as Record<string, string>)[entity] ?? summary;
  }
  return summary || titleCase(event);
}

const NAME_OF: Record<string, { table: string; column: string }> = {
  client: { table: "clients", column: "name" }, project: { table: "projects", column: "name" }, task: { table: "tasks", column: "title" },
  opportunity: { table: "opportunities", column: "name" }, email: { table: "email_messages", column: "subject" },
};

async function namesFor(type: string, ids: string[]): Promise<Map<string, string>> {
  const spec = NAME_OF[type];
  if (!spec || ids.length === 0) return new Map();
  const rows = await db.select(spec.table, { id: `in.(${ids.join(",")})`, select: `id,${spec.column}` });
  return new Map(rows.map(r => [str(r.id), str(r[spec.column])]));
}

export async function recentActivity(limit = 8): Promise<FeedItem[]> {
  const [events, invoiceEvents] = await Promise.all([
    db.select("activity_events", { order: "created_at.desc", limit: String(limit + 8) }),
    db.select("invoice_events", { order: "created_at.desc", limit: String(limit + 8) }),
  ]);

  const byType = new Map<string, Set<string>>();
  for (const e of events) { const t = str(e.entity_type); (byType.get(t) ?? byType.set(t, new Set()).get(t)!).add(str(e.entity_id)); }
  const named = new Map<string, Map<string, string>>(await Promise.all([...byType].map(async ([t, ids]) => [t, await namesFor(t, [...ids])] as const)));

  const invoiceIds = [...new Set(invoiceEvents.map(e => str(e.invoice_id)))];
  const invoices: Row[] = invoiceIds.length ? await db.select("invoices", { id: `in.(${invoiceIds.join(",")})`, select: "id,invoice_number,client_id" }) : [];
  const clientIds = [...new Set(invoices.map(i => str(i.client_id)).filter(Boolean))];
  const clients = clientIds.length ? await db.select("clients", { id: `in.(${clientIds.join(",")})`, select: "id,name" }) : [];
  const clientName = new Map(clients.map(c => [str(c.id), str(c.name)]));
  const invoiceLabel = new Map(invoices.map(i => [str(i.id), [str(i.invoice_number), clientName.get(str(i.client_id))].filter(Boolean).join(" · ")]));

  const items = [
    ...events.map(e => ({ at: str(e.created_at), id: str(e.id), title: headline(str(e.entity_type), str(e.event_type), str(e.summary)), subject: named.get(str(e.entity_type))?.get(str(e.entity_id)) ?? "" })),
    ...invoiceEvents.map(e => ({ at: str(e.created_at), id: str(e.id), title: headline("invoice", str(e.event_type), str(e.details)), subject: invoiceLabel.get(str(e.invoice_id)) ?? "" })),
  ];
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map(i => ({ id: i.id, title: i.title, subject: i.subject, time: relativeTime(i.at) }));
}
