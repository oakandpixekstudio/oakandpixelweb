import { z } from "zod";
import { DbError, db, eq } from "./crm-db";
import { isUuid } from "./crm-map";
import { actingMember } from "./crm-settings";

/**
 * The records that hang off a client, project, task or invoice: notes, subtasks, comments, payments and
 * the activity feed. They load when a detail screen opens, not with the main state, so the first load stays small.
 */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const fail = (status: number, message: string): never => { throw new DbError(status, message); };

export type Note = { id: string; body: string; author: string; at: string; edited: boolean };
export type Subtask = { id: string; label: string; done: boolean };
export type Comment = { id: string; body: string; author: string; at: string };
export type Payment = { id: string; amount: number; method: string; reference: string; at: string; voided: boolean };
export type ActivityItem = { id: string; title: string; detail: string; at: string };

async function names(): Promise<Map<string, string>> {
  return new Map((await db.select("members", { select: "id,full_name" })).map(m => [str(m.id), str(m.full_name)]));
}
const authorOf = (people: Map<string, string>, id: unknown) => people.get(str(id)) || "Oak & Pixel Admin";

const requireUuid = (id: string, what: string) => { if (!isUuid(id)) fail(404, `${what} not found`); };
const oneRow = (rows: Row[], what: string): Row => { if (!rows[0]) fail(404, `${what} not found`); return rows[0]; };

// ---- notes ------------------------------------------------------------------------------------

export const NOTE_SCOPES = ["client", "project", "invoice"] as const;
export type NoteScope = (typeof NOTE_SCOPES)[number];
export const isNoteScope = (v: string): v is NoteScope => (NOTE_SCOPES as readonly string[]).includes(v);
const NOTE_COLUMN: Record<NoteScope, string> = { client: "client_id", project: "project_id", invoice: "invoice_id" };

/** An invoice is addressed by its number in the UI; everything else by uuid. */
async function ownerId(scope: NoteScope | "task", id: string): Promise<string> {
  if (scope === "invoice") return str(oneRow(await db.select("invoices", { invoice_number: eq(id), select: "id", limit: "1" }), "Invoice").id);
  requireUuid(id, scope);
  return id;
}

export async function listNotes(scope: NoteScope, id: string): Promise<Note[]> {
  const owner = await ownerId(scope, id), people = await names();
  const rows = await db.select("notes", { [NOTE_COLUMN[scope]]: eq(owner), order: "created_at.desc" });
  return rows.map(r => ({ id: str(r.id), body: str(r.body), author: authorOf(people, r.author_id), at: str(r.created_at), edited: Boolean(r.edited_at) }));
}
export async function addNote(scope: NoteScope, id: string, body: string): Promise<Note[]> {
  const owner = await ownerId(scope, id);
  await db.insert("notes", { [NOTE_COLUMN[scope]]: owner, body, author_id: (await actingMember())?.id ?? null });
  return listNotes(scope, id);
}
export async function editNote(noteId: string, body: string): Promise<void> {
  requireUuid(noteId, "Note");
  oneRow(await db.update("notes", { id: eq(noteId) }, { body, edited_at: new Date().toISOString() }), "Note");
}
export async function deleteNote(noteId: string): Promise<void> { requireUuid(noteId, "Note"); await db.remove("notes", { id: eq(noteId) }); }

// ---- activity ---------------------------------------------------------------------------------

const EVENT_TITLES: Record<string, string> = { created: "Created", status_changed: "Status changed", payment_recorded: "Payment recorded", payment_voided: "Payment reversed" };
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/^./, c => c.toUpperCase());

export const ACTIVITY_SCOPES = ["client", "project", "task", "invoice"] as const;
export type ActivityScope = (typeof ACTIVITY_SCOPES)[number];
export const isActivityScope = (v: string): v is ActivityScope => (ACTIVITY_SCOPES as readonly string[]).includes(v);

export async function listActivity(scope: ActivityScope, id: string): Promise<ActivityItem[]> {
  if (scope === "invoice") {
    const owner = await ownerId("invoice", id);
    return (await db.select("invoice_events", { invoice_id: eq(owner), order: "created_at.desc", limit: "100" }))
      .map(r => ({ id: str(r.id), title: EVENT_TITLES[str(r.event_type)] ?? titleCase(str(r.event_type)), detail: str(r.details), at: str(r.created_at) }));
  }
  requireUuid(id, scope);
  return (await db.select("activity_events", { entity_type: eq(scope), entity_id: eq(id), order: "created_at.desc", limit: "100" }))
    .map(r => ({ id: str(r.id), title: EVENT_TITLES[str(r.event_type)] ?? titleCase(str(r.event_type)), detail: str(r.summary), at: str(r.created_at) }));
}

/** Add a line to a record's activity feed. Never blocks the change that caused it. */
export async function logActivity(entityType: ActivityScope | "opportunity" | "email", entityId: unknown, eventType: string, summary: string) {
  try {
    if (!isUuid(str(entityId))) return;
    await db.insert("activity_events", { entity_type: entityType, entity_id: entityId, event_type: eventType, summary: summary.slice(0, 300), actor_id: (await actingMember())?.id ?? null });
  } catch (error) { console.error("[crm] activity skipped", error); }
}

// ---- subtasks and comments --------------------------------------------------------------------

export async function listSubtasks(taskId: string): Promise<Subtask[]> {
  requireUuid(taskId, "Task");
  return (await db.select("task_subtasks", { task_id: eq(taskId), order: "position.asc,created_at.asc" })).map(r => ({ id: str(r.id), label: str(r.label), done: Boolean(r.completed_at) }));
}
export async function addSubtask(taskId: string, label: string): Promise<Subtask[]> {
  requireUuid(taskId, "Task");
  const last = (await db.select("task_subtasks", { task_id: eq(taskId), select: "position", order: "position.desc", limit: "1" }))[0];
  await db.insert("task_subtasks", { task_id: taskId, label, position: last ? num(last.position) + 1 : 0 });
  return listSubtasks(taskId);
}
export async function updateSubtask(taskId: string, subtaskId: string, change: { done?: boolean; label?: string }): Promise<Subtask[]> {
  requireUuid(taskId, "Task"); requireUuid(subtaskId, "Subtask");
  const patch: Row = {};
  if (change.label !== undefined) patch.label = change.label;
  if (change.done !== undefined) { patch.completed_at = change.done ? new Date().toISOString() : null; patch.completed_by = change.done ? ((await actingMember())?.id ?? null) : null; }
  if (Object.keys(patch).length) oneRow(await db.update("task_subtasks", { id: eq(subtaskId), task_id: eq(taskId) }, patch), "Subtask");
  return listSubtasks(taskId);
}
export async function deleteSubtask(taskId: string, subtaskId: string): Promise<Subtask[]> {
  requireUuid(taskId, "Task"); requireUuid(subtaskId, "Subtask");
  await db.remove("task_subtasks", { id: eq(subtaskId), task_id: eq(taskId) });
  return listSubtasks(taskId);
}

export async function listComments(taskId: string): Promise<Comment[]> {
  requireUuid(taskId, "Task");
  const people = await names();
  return (await db.select("task_comments", { task_id: eq(taskId), order: "created_at.asc" })).map(r => ({ id: str(r.id), body: str(r.body), author: authorOf(people, r.author_id), at: str(r.created_at) }));
}
export async function addComment(taskId: string, body: string): Promise<Comment[]> {
  requireUuid(taskId, "Task");
  await db.insert("task_comments", { task_id: taskId, body, author_id: (await actingMember())?.id ?? null });
  return listComments(taskId);
}
export async function deleteComment(taskId: string, commentId: string): Promise<Comment[]> {
  requireUuid(taskId, "Task"); requireUuid(commentId, "Comment");
  await db.remove("task_comments", { id: eq(commentId), task_id: eq(taskId) });
  return listComments(taskId);
}

// ---- payments ---------------------------------------------------------------------------------

/**
 * Payments drive an invoice's paid amount. Invoices created before payments were tracked (or edited with
 * a typed "amount paid") carry money no payment explains, so it is written down as one opening payment
 * first. Without that, the next payment would recalculate the total and silently drop it.
 */
async function reconcile(invoice: Row): Promise<void> {
  const active = (await db.select("invoice_payments", { invoice_id: eq(str(invoice.id)), voided_at: "is.null", select: "amount" })).reduce((s, p) => s + num(p.amount), 0);
  const gap = Math.round((num(invoice.amount_paid) - active) * 100) / 100;
  if (gap <= 0.004) return;
  const started = new Date().toISOString();
  await db.insert("invoice_payments", { invoice_id: invoice.id, amount: gap, method: "EFT", reference: "Recorded before payments were tracked", received_at: str(invoice.issue_date) ? `${str(invoice.issue_date).slice(0, 10)}T12:00:00Z` : started });
  // The database logs "payment recorded" for it with today's date, which would be untrue for money received earlier.
  await db.remove("invoice_events", { invoice_id: eq(str(invoice.id)), event_type: eq("payment_recorded"), created_at: `gte.${started}` });
}

const invoiceRow = async (number: string) => oneRow(await db.select("invoices", { invoice_number: eq(number), limit: "1" }), "Invoice");
const paymentsOf = async (invoiceId: string): Promise<Payment[]> =>
  (await db.select("invoice_payments", { invoice_id: eq(invoiceId), order: "received_at.desc,created_at.desc" })).map(r => ({ id: str(r.id), amount: num(r.amount), method: str(r.method), reference: str(r.reference), at: str(r.received_at), voided: Boolean(r.voided_at) }));

export async function listPayments(number: string): Promise<Payment[]> {
  const invoice = await invoiceRow(number);
  await reconcile(invoice);
  return paymentsOf(str(invoice.id));
}

export const paymentSchema = z.object({
  amount: z.number().positive("Enter an amount above zero.").max(100_000_000),
  method: z.enum(["EFT", "Card", "Cash", "Other"]).default("EFT"),
  reference: z.string().trim().max(120).default(""),
  receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").optional(),
});

export async function addPayment(number: string, input: z.infer<typeof paymentSchema>): Promise<Payment[]> {
  const invoice = await invoiceRow(number);
  if (invoice.status === "Draft") fail(422, "Send the invoice before recording a payment.");
  await reconcile(invoice);
  const fresh = await invoiceRow(number);
  const balance = Math.round((num(fresh.grand_total) - num(fresh.amount_paid)) * 100) / 100;
  if (input.amount > balance + 0.004) fail(422, balance > 0 ? "That is more than the balance due." : "This invoice is already paid in full.");
  await db.insert("invoice_payments", { invoice_id: invoice.id, amount: input.amount, method: input.method, reference: input.reference || null, received_at: input.receivedAt ? `${input.receivedAt}T12:00:00Z` : new Date().toISOString(), recorded_by: (await actingMember())?.id ?? null });
  return paymentsOf(str(invoice.id));
}

/** Payments are reversed, never deleted, so the history stays honest. */
export async function voidPayment(number: string, paymentId: string, reason: string): Promise<Payment[]> {
  requireUuid(paymentId, "Payment");
  const invoice = await invoiceRow(number);
  await reconcile(invoice);
  oneRow(await db.update("invoice_payments", { id: eq(paymentId), invoice_id: eq(str(invoice.id)), voided_at: "is.null" }, { voided_at: new Date().toISOString(), void_reason: reason || null }), "Payment");
  await db.insert("invoice_events", { invoice_id: invoice.id, event_type: "payment_voided", details: reason ? `A payment was reversed: ${reason}` : "A payment was reversed", actor_id: (await actingMember())?.id ?? null });
  // A reversed payment can leave a Paid invoice short again.
  const after = await invoiceRow(number);
  if (after.status === "Paid" && num(after.amount_paid) < num(after.grand_total)) await db.update("invoices", { invoice_number: eq(number) }, { status: "Sent" });
  return paymentsOf(str(invoice.id));
}

export const bodySchema = z.object({ body: z.string().trim().min(1, "Write something first.").max(4000) });
export const labelSchema = z.object({ label: z.string().trim().min(1, "Write something first.").max(300) });
export const subtaskPatchSchema = z.object({ done: z.boolean().optional(), label: z.string().trim().min(1).max(300).optional() });
export const voidSchema = z.object({ reason: z.string().trim().max(200).default("") });
