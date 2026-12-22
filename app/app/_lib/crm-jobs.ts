import { db, eq } from "./crm-db";
import { emit } from "./crm-notify";
import { displayDate } from "./crm-map";
import { patchEntity } from "./crm-service";

/**
 * The once-a-day job (see vercel.json). Nothing else in the workspace runs on a clock, so this is
 * where time-based events come from:
 *  - a Sent invoice whose due date has passed becomes Overdue (and raises the "overdue" notification);
 *  - a task due tomorrow raises "Task due soon".
 * Running it twice in a day does no harm: an invoice only changes once, and a task is announced once.
 */

type Row = Record<string, unknown>;
const TZ = "Africa/Johannesburg";
const HOURS_BETWEEN_REMINDERS = 20;

/** Calendar date ("2026-12-22") in Johannesburg, `plusDays` from `now`. */
export const localDate = (now: Date, plusDays = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now.getTime() + plusDays * 86_400_000));

export type DailyResult = { today: string; dryRun: boolean; overdueInvoices: string[]; tasksDueTomorrow: string[] };

export async function runDaily({ now = new Date(), dryRun = false }: { now?: Date; dryRun?: boolean } = {}): Promise<DailyResult> {
  const today = localDate(now), tomorrow = localDate(now, 1);
  const [clients, projects] = await Promise.all([db.select("clients", { archived_at: "is.null", select: "id" }), db.select("projects", { archived_at: "is.null", select: "id" })]);
  const liveClients = new Set(clients.map(c => String(c.id))), liveProjects = new Set(projects.map(p => String(p.id)));

  const overdue = (await db.select("invoices", { status: eq("Sent"), due_date: `lt.${today}`, select: "invoice_number,client_id" })).filter(i => liveClients.has(String(i.client_id)));
  const overdueInvoices = overdue.map(i => String(i.invoice_number));
  if (!dryRun) for (const number of overdueInvoices) await patchEntity("invoices", number, { status: "Overdue" });

  const tasks = (await db.select("tasks", { status: "neq.Completed", due_date: eq(tomorrow), select: "id,title,project_id,due_date" })).filter(t => liveProjects.has(String(t.project_id)));
  const since = new Date(now.getTime() - HOURS_BETWEEN_REMINDERS * 3_600_000).toISOString();
  const fresh: Row[] = [];
  for (const task of tasks) {
    const sent = await db.select("notifications", { type: eq("task"), entity_id: eq(String(task.id)), created_at: `gte.${since}`, select: "id", limit: "1" });
    if (!sent.length) fresh.push(task);
  }
  if (!dryRun) for (const task of fresh) await emit([{ type: "task", event: "due", title: "Task due soon", body: `${String(task.title)} · due ${displayDate(task.due_date)}`, href: "/tasks" }], String(task.id));

  return { today, dryRun, overdueInvoices, tasksDueTomorrow: fresh.map(t => String(t.title)) };
}
