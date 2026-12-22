import type { AppNotification, AppSignature, Client, ClientContact, EmailMessage, Invoice, Opportunity, Project, Task, Template } from "@/_types";
import { DbError, db, eq } from "./crm-db";
import {
  clientFromRow, clientToRow, emailFromRow, emailToRow, invoiceFromRow, invoiceItemRows, invoiceToRow, isUuid, notificationFromRow, opportunityFromRow, opportunityToRow,
  projectFromRow, projectToRow, signatureFromRow, taskFromRow, taskToRow, templateFromRow, templateToRow,
} from "./crm-map";
import { draftsFor, emit } from "./crm-notify";
import { logActivity } from "./crm-related";
import { actingMember, loadAudit, loadSettings } from "./crm-settings";
import type { AuditEntry } from "./crm-settings";

type Row = Record<string, unknown>;

export type CrmState = {
  clients: Client[]; projects: Project[]; opportunities: Opportunity[]; tasks: Task[]; emails: EmailMessage[];
  templates: Template[]; invoices: Invoice[]; notifications: AppNotification[]; signature: AppSignature | null;
  settings: Record<string, unknown>; audit: AuditEntry[];
};

export const ENTITIES = ["clients", "projects", "opportunities", "tasks", "emails", "templates", "invoices"] as const;
export type Entity = (typeof ENTITIES)[number];
export const isEntity = (value: string): value is Entity => (ENTITIES as readonly string[]).includes(value);

/** Ids from the UI are validated before they go into a query string. Invoices are keyed by their number. */
export const validId = (entity: Entity, id: string) => (entity === "invoices" ? /^[A-Za-z0-9-]{1,40}$/.test(id) : isUuid(id));

const byId = <T extends { id: string }>(rows: T[]) => new Set(rows.map(r => r.id));
const group = (rows: Row[], key: string) => rows.reduce<Map<string, Row[]>>((m, r) => { const k = String(r[key]); m.set(k, [...(m.get(k) ?? []), r]); return m; }, new Map());

// ---- read ------------------------------------------------------------------------------------

export async function loadState(): Promise<CrmState> {
  const newest = { order: "created_at.desc" };
  const [clientRows, contactRows, projectRows, oppRows, taskRows, emailRows, templateRows, invoiceRows, itemRows, noteRows, member, attachmentRows, settings, audit] = await Promise.all([
    db.select("clients", { archived_at: "is.null", ...newest }), db.select("client_contacts", { order: "created_at.asc" }),
    db.select("projects", { archived_at: "is.null", ...newest }), db.select("opportunities", newest), db.select("tasks", newest),
    db.select("email_messages", { ...newest, limit: "500" }), db.select("templates", { active: "is.true", ...newest }),
    db.select("invoices", newest), db.select("invoice_items"), db.select("notifications", { ...newest, limit: "50" }), actingMember(), db.select("email_attachments", { order: "created_at.asc" }),
    loadSettings(), loadAudit().catch(error => { console.error("[crm] audit log could not be read", error); return [] as AuditEntry[]; }),
  ]);

  const contacts = group(contactRows, "client_id"), items = group(itemRows, "invoice_id"), attachments = group(attachmentRows, "message_id");
  const clients = clientRows.map(r => clientFromRow(r, contacts.get(String(r.id))));
  const clientIds = byId(clients);
  // Rows that belong to an archived (deleted) client or project are hidden, mirroring the UI's cascade.
  const projects = projectRows.map(projectFromRow).filter(p => clientIds.has(p.clientId));
  const projectIds = byId(projects);
  const orphanProject = (id?: string) => (id && projectIds.has(id) ? id : undefined);

  const signatureRow = member ? (await db.select("email_signatures", { member_id: eq(String(member.id)) }))[0] : undefined;
  return {
    clients, projects,
    opportunities: oppRows.map(opportunityFromRow).filter(o => clientIds.has(o.clientId)),
    tasks: taskRows.map(taskFromRow).filter(t => projectIds.has(t.projectId)),
    emails: emailRows.map(r => {
      // Pictures that already show inside the message body are not listed again as attachments.
      const files = (attachments.get(String(r.id)) ?? []).filter(a => !String(r.body_html ?? "").includes(`/api/crm/email-asset/${String(a.id)}`));
      return emailFromRow(r, files.map(a => String(a.file_name)), files.map(a => (a.storage_path ? String(a.id) : "")));
    }).filter(e => !e.clientId || clientIds.has(e.clientId)).map(e => ({ ...e, projectId: orphanProject(e.projectId) })),
    templates: templateRows.map(templateFromRow),
    invoices: invoiceRows.filter(r => clientIds.has(String(r.client_id))).map(r => invoiceFromRow(r, items.get(String(r.id)))).map(i => ({ ...i, projectId: orphanProject(i.projectId) })),
    notifications: noteRows.map(notificationFromRow),
    signature: signatureRow ? signatureFromRow(signatureRow) : null,
    settings, audit,
  };
}

// ---- write -----------------------------------------------------------------------------------

const one = (rows: Row[], what: string): Row => { if (!rows[0]) throw new DbError(404, `${what} not found`); return rows[0]; };

async function saveClient(input: Client): Promise<Client> {
  const [row] = await db.upsert("clients", { id: input.id, ...clientToRow(input) });
  if (input.contacts) {
    const wanted = input.contacts.map((c: ClientContact) => ({ ...(isUuid(c.id) ? { id: c.id } : {}), client_id: input.id, name: c.name, role: c.role, email: c.email, phone: c.phone, is_primary: c.primary }));
    const existing = await db.select("client_contacts", { client_id: eq(input.id), select: "id" });
    const keep = new Set(wanted.map(w => w.id).filter(Boolean));
    for (const old of existing) if (!keep.has(String(old.id))) await db.remove("client_contacts", { id: eq(String(old.id)) });
    const withId = wanted.filter(w => w.id), withoutId = wanted.filter(w => !w.id);
    if (withId.length) await db.upsert("client_contacts", withId);
    if (withoutId.length) await db.insert("client_contacts", withoutId);
  }
  const contacts = await db.select("client_contacts", { client_id: eq(input.id), order: "created_at.asc" });
  // Re-read: triggers mirror the primary contact onto the client row.
  const fresh = (await db.select("clients", { id: eq(input.id) }))[0] ?? row;
  return clientFromRow(fresh, contacts);
}

async function saveInvoice(input: Invoice): Promise<Invoice> {
  const existing = (await db.select("invoices", { invoice_number: eq(input.id), select: "id" }))[0];
  const row = invoiceToRow(input);
  const saved = existing ? one(await db.update("invoices", { id: eq(String(existing.id)) }, row), "Invoice") : one(await db.insert("invoices", row), "Invoice");
  const invoiceId = String(saved.id);
  await db.remove("invoice_items", { invoice_id: eq(invoiceId) });
  const items = input.items.length ? await db.insert("invoice_items", invoiceItemRows(invoiceId, input.items)) : [];
  return invoiceFromRow(saved, items);
}

async function saveEmail(input: EmailMessage): Promise<EmailMessage> {
  const row: Row = { id: input.id, ...emailToRow(input) };
  const now = new Date().toISOString();
  const exists = (await db.select("email_messages", { id: eq(input.id), select: "id" })).length > 0;
  if (!exists) { if (row.direction === "outbound") row.sent_at = now; else row.received_at = now; }
  const saved = emailFromRow(one(await db.upsert("email_messages", row), "Email"));
  if (input.attachments) await syncAttachments(input.id, input.attachments);
  return { ...saved, ...(input.attachments?.length ? { attachments: input.attachments } : {}) };
}

/** The composer records attachment names only (no file is uploaded), so the names are what is kept. */
async function syncAttachments(messageId: string, names: string[]) {
  // Files that were saved from a received email stay as they are; only the name-only rows follow the list.
  const kept = new Set((await db.select("email_attachments", { message_id: eq(messageId), storage_path: "not.is.null", select: "file_name" })).map(r => String(r.file_name)));
  await db.remove("email_attachments", { message_id: eq(messageId), storage_path: "is.null" });
  const fresh = names.filter(name => !kept.has(name.slice(0, 300)));
  if (fresh.length) await db.insert("email_attachments", fresh.map(file_name => ({ message_id: messageId, file_name: file_name.slice(0, 300) })));
}

/** Create or fully update one record. Returns it as the UI shapes it, so the UI can adopt the saved copy. */
export async function upsertEntity(entity: Entity, input: unknown): Promise<unknown> {
  const id = (input as { id: string }).id;
  const before = await snapshot(entity, id);
  const saved = await writeEntity(entity, input);
  const changes = rowOf(entity, input as never);
  await notifyChange(entity, before, changes);
  await trackActivity(entity, id, before, changes);
  return saved;
}

const NOTIFIABLE: readonly Entity[] = ["clients", "projects", "opportunities", "invoices", "emails"];
const tableOf = (entity: Entity) => (entity === "emails" ? "email_messages" : entity);
const keyOf = (entity: Entity, id: string): Record<string, string> => (entity === "invoices" ? { invoice_number: eq(id) } : { id: eq(id) });
/** The stored record before a change, so notifications can tell what changed. Not needed for entities that never notify. */
async function snapshot(entity: Entity, id: string): Promise<Row | undefined> {
  if (!NOTIFIABLE.includes(entity) && entity !== "tasks") return undefined;
  return (await db.select(tableOf(entity), { ...keyOf(entity, id), limit: "1" }))[0];
}
const rowOf = (entity: Entity, input: Partial<Client & Project & Opportunity & Invoice & EmailMessage>): Row =>
  entity === "clients" ? clientToRow(input) : entity === "projects" ? projectToRow(input) : entity === "opportunities" ? opportunityToRow(input) : entity === "invoices" ? invoiceToRow(input) : entity === "emails" ? emailToRow(input) : entity === "tasks" ? taskToRow(input as never) : {};
/** Notifications never get in the way of saving: any failure here is logged and ignored. */
async function notifyChange(entity: Entity, before: Row | undefined, changes: Row) {
  if (!NOTIFIABLE.includes(entity)) return;
  try {
    const after = { ...before, ...changes };
    const clientId = typeof after.client_id === "string" ? after.client_id : "";
    const clientName = clientId && isUuid(clientId) ? String((await db.select("clients", { id: eq(clientId), select: "name", limit: "1" }))[0]?.name ?? "") : "";
    const wonStages = entity === "opportunities" ? (await db.select("pipeline_stages", { kind: eq("won"), select: "name" })).map(r => String(r.name)) : undefined;
    await emit(draftsFor(entity, before, after, clientName, wonStages), typeof after.id === "string" ? after.id : undefined);
  } catch (error) { console.error("[crm] notification skipped", error); }
}

/** Feeds the Activity tabs: a line when a client, project or task is created or changes stage. Best effort, like notifications. */
async function trackActivity(entity: Entity, id: string, before: Row | undefined, changes: Row) {
  const type = entity === "clients" ? "client" : entity === "projects" ? "project" : entity === "tasks" ? "task" : entity === "opportunities" ? "opportunity" : entity === "emails" ? "email" : null;
  if (!type) return;
  const after = { ...before, ...changes }, field = entity === "clients" ? "status" : entity === "projects" || entity === "opportunities" ? "stage" : "status";
  if (!before) { await logActivity(type, id, "created", type === "email" ? (after.folder === "Sent" ? "Email sent" : "Email drafted") : `${type[0].toUpperCase()}${type.slice(1)} created`); return; }
  if (type === "email") return; // moving mail between folders is not news
  if (changes[field] !== undefined && before[field] !== after[field]) await logActivity(type, id, "status_changed", `${entity === "projects" ? "Moved" : "Status changed"} from ${String(before[field])} to ${String(after[field])}`);
}

export async function listNotifications(): Promise<AppNotification[]> {
  return (await db.select("notifications", { order: "created_at.desc", limit: "50" })).map(notificationFromRow);
}

async function writeEntity(entity: Entity, input: unknown): Promise<unknown> {
  switch (entity) {
    case "clients": return saveClient(input as Client);
    case "projects": { const p = input as Project; return projectFromRow(one(await db.upsert("projects", { id: p.id, ...projectToRow(p) }), "Project")); }
    case "opportunities": { const o = input as Opportunity; return opportunityFromRow(one(await db.upsert("opportunities", { id: o.id, ...opportunityToRow(o) }), "Opportunity")); }
    case "tasks": { const t = input as Task; return taskFromRow(one(await db.upsert("tasks", { id: t.id, ...taskToRow(t) }), "Task")); }
    case "templates": { const t = input as Template; return templateFromRow(one(await db.upsert("templates", { id: t.id, active: true, ...templateToRow(t) }), "Template")); }
    case "invoices": return saveInvoice(input as Invoice);
    case "emails": return saveEmail(input as EmailMessage);
  }
}

/** Change a few fields of one record, e.g. a card moved to another board column. */
export async function patchEntity(entity: Entity, id: string, patch: Record<string, unknown>): Promise<void> {
  const key = keyOf(entity, id);
  const rows: Record<Exclude<Entity, "clients" | "invoices" | "emails" | "templates">, (p: never) => Row> = { projects: projectToRow, opportunities: opportunityToRow, tasks: taskToRow };
  const row = entity === "clients" ? clientToRow(patch) : entity === "invoices" ? invoiceToRow(patch) : entity === "emails" ? emailToRow(patch) : entity === "templates" ? templateToRow(patch) : rows[entity](patch as never);
  const before = await snapshot(entity, id);
  if (Object.keys(row).length) one(await db.update(tableOf(entity), key, row), "Record");
  if (entity === "emails" && Array.isArray(patch.attachments)) await syncAttachments(id, patch.attachments.map(String));
  await notifyChange(entity, before, row);
  await trackActivity(entity, id, before, row);
}

/** Delete one record. Clients, projects and templates are archived instead of destroyed, as the schema asks. */
export async function deleteEntity(entity: Entity, id: string): Promise<void> {
  const archived = { archived_at: new Date().toISOString() };
  switch (entity) {
    case "clients": await db.update("clients", { id: eq(id) }, archived); await db.update("projects", { client_id: eq(id) }, archived); return;
    case "projects": await db.update("projects", { id: eq(id) }, archived); return;
    case "templates": await db.update("templates", { id: eq(id) }, { active: false }); return;
    case "invoices": await db.remove("invoices", { invoice_number: eq(id) }); return;
    case "emails": await db.remove("email_messages", { id: eq(id) }); return;
    default: await db.remove(entity, { id: eq(id) });
  }
}

export async function markNotificationRead(id: string | "all"): Promise<void> {
  const patch = { read_at: new Date().toISOString() };
  if (id === "all") await db.update("notifications", { read_at: "is.null" }, patch);
  else await db.update("notifications", { id: eq(id) }, patch);
}

export async function saveSignature(signature: AppSignature): Promise<void> {
  const member = await actingMember();
  if (!member) throw new DbError(409, "Create the first Owner member before saving a signature.");
  await db.upsert("email_signatures", { member_id: member.id, html: signature.html, banner_path: signature.banner ?? null, enabled: signature.enabled }, "member_id");
}
