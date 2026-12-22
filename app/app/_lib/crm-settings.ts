import { z } from "zod";
import { DbError, db, eq } from "./crm-db";
import { isUuid } from "./crm-map";

/**
 * Settings tabs <-> `crm` tables. Each key below is one Settings panel's saved state, in the
 * exact shape the panel already uses (see app/_features/settings-*.tsx), so the panels do not change.
 *
 * Reads return the panel's value. Writes return the canonical value after saving, so the panel can
 * adopt database-assigned ids. Lists are saved as a diff: changed items, removed ids, and the order.
 */

type Row = Record<string, unknown>;
export type AuditEntry = { id: string; time: string; actor: string; area: string; action: string };

export const SETTING_KEYS = ["project", "invoicing", "email", "notifications", "organisation", "automation", "services", "stages", "members", "roles", "integrations"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export const isSettingKey = (v: string): v is SettingKey => (SETTING_KEYS as readonly string[]).includes(v);

const MODULES = ["Clients", "Projects", "Pipeline", "Tasks", "Emails", "Templates", "Invoices", "Reports", "Website Audit", "Settings"] as const;
const SYSTEM_ROLES = ["Owner", "Admin", "Manager", "Member", "Viewer"] as const;
const str = (v: unknown, d = "") => (typeof v === "string" ? v : v == null ? d : String(v));
const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const hhmm = (v: unknown, d: string) => (/^\d{2}:\d{2}/.test(str(v)) ? str(v).slice(0, 5) : d);
const inList = (ids: string[]) => `in.(${ids.join(",")})`;
const first = async (table: string, query: Record<string, string> = {}) => (await db.select(table, { limit: "1", ...query }))[0];

/** The workspace has one shared password, so per-person rows (notification choices) belong to the first active member. */
export async function actingMember(): Promise<Row | undefined> {
  return first("members", { status: "eq.Active", order: "created_at.asc" });
}

// ---- schemas (what the browser may send) ------------------------------------------------------

const short = z.string().max(300), long = z.string().max(5000), pct = z.number().min(0).max(100);
const project = z.object({
  prefix: z.string().regex(/^[A-Za-z0-9]{1,6}$/), defaultStage: z.enum(["Backlog", "To Do", "In Progress"]), priority: z.enum(["Low", "Medium", "High"]), dueDays: z.number().int().min(1).max(365),
  approval: z.boolean(), timeTracking: z.boolean(), autoArchive: z.boolean(), archiveDays: z.number().int().min(1).max(365), portal: z.boolean(), statuses: z.array(short.min(1)).min(1).max(30),
});
const invoicing = z.object({
  prefix: z.string().regex(/^[A-Za-z0-9-]{1,8}$/), next: z.number().int().min(1), vat: pct, terms: z.enum(["0", "7", "14", "30", "60"]), bank: short, holder: short, account: z.string().regex(/^(\d{6,16})?$/),
  branch: short, accountType: z.enum(["Business cheque", "Business savings", "Current", "Savings"]), reference: z.enum(["Invoice number", "Client name", "Project name"]), lateFee: pct,
  remindBefore: z.boolean(), remindAfter: z.boolean(), eft: z.boolean(), card: z.boolean(), footer: long,
});
const email = z.object({ fromName: short.min(1), fromEmail: short, replyTo: short, bccSelf: z.boolean(), undoSeconds: z.enum(["0", "5", "10", "30"]), trackOpens: z.boolean() });
const channel = z.object({ app: z.boolean(), email: z.boolean() });
const notifications = z.object({ pauseAll: z.boolean(), digest: z.enum(["Off", "Daily", "Weekly"]), quiet: z.boolean(), from: z.string().regex(/^\d{2}:\d{2}$/), to: z.string().regex(/^\d{2}:\d{2}$/), prefs: z.record(z.string().max(30), channel) });
const organisation = z.object({ name: short.min(1), registration: short, vat: short, industry: short, timezone: short, email: short, phone: short, address: short });

const idText = z.string().min(1).max(80);
const automationItem = z.object({ id: idText, name: short.min(1), trigger: short, action: short, delay: z.number().int().min(0).max(90), enabled: z.boolean() });
const serviceItem = z.object({ id: idText, name: short.min(1), description: long, setup: z.number().min(0).max(1e9), monthly: z.number().min(0).max(1e9), active: z.boolean() });
const stageItem = z.object({ id: idText, name: short.min(1), probability: z.number().int().min(0).max(100), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/) });
const memberItem = z.object({ id: idText, name: short.min(1), email: short.min(3), role: short, status: z.enum(["Active", "Invited", "Disabled"]), last: short.optional() });
const permsSchema = z.record(z.string().max(30), z.object({ view: z.boolean(), create: z.boolean(), edit: z.boolean(), delete: z.boolean() }));
const roleItem = z.object({ id: idText, name: short.min(1), description: long, system: z.boolean(), perms: permsSchema });

const list = <T extends z.ZodType>(item: T) => z.object({ upsert: z.array(item).max(500), remove: z.array(idText).max(500), order: z.array(idText).max(500) });
const SCHEMAS = {
  project: z.object({ value: project }), invoicing: z.object({ value: invoicing }), email: z.object({ value: email }), notifications: z.object({ value: notifications }), organisation: z.object({ value: organisation }),
  automation: list(automationItem), services: list(serviceItem), stages: list(stageItem), members: list(memberItem), roles: list(roleItem),
  integrations: z.object({ upsert: z.record(z.string().max(40), z.string().max(40)), remove: z.array(z.string().max(40)).max(50) }),
} as const;
export const parseSetting = (key: SettingKey, body: unknown) => SCHEMAS[key].safeParse(body);

type ListBody = { upsert: Row[]; remove: string[]; order: string[] };

/** Upsert the changed items, delete the removed ones, and return the map from the UI's temporary ids to real ones. */
async function applyList(table: string, body: ListBody, toRow: (item: Row) => Row): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const item of body.upsert) {
    const id = str(item.id);
    const saved = isUuid(id) ? (await db.update(table, { id: eq(id) }, toRow(item)))[0] : (await db.insert(table, toRow(item)))[0];
    if (!saved) throw new DbError(404, `${table} record not found`);
    ids.set(id, str(saved.id));
  }
  const gone = body.remove.filter(isUuid);
  if (gone.length) await db.remove(table, { id: inList(gone) });
  return ids;
}
const reorder = async (table: string, order: string[], ids: Map<string, string>) => {
  for (const [index, id] of order.entries()) { const real = ids.get(id) ?? id; if (isUuid(real)) await db.update(table, { id: eq(real) }, { sort_order: index + 1 }); }
};

// ---- project ----------------------------------------------------------------------------------

async function loadProject() {
  const [r, statuses] = await Promise.all([first("project_settings"), db.select("task_statuses", { order: "sort_order.asc" })]);
  if (!r) return null;
  return { prefix: str(r.id_prefix), defaultStage: str(r.default_stage), priority: str(r.default_task_priority), dueDays: num(r.default_due_days, 30), approval: r.require_client_approval === true, timeTracking: r.track_time === true,
    autoArchive: r.auto_archive === true, archiveDays: num(r.archive_after_days, 60), portal: r.client_portal === true, statuses: statuses.map(s => str(s.name)) };
}
async function saveProject(v: z.infer<typeof project>) {
  await db.upsert("project_settings", { id: true, id_prefix: v.prefix, default_due_days: v.dueDays, default_stage: v.defaultStage, default_task_priority: v.priority, require_client_approval: v.approval, track_time: v.timeTracking,
    client_portal: v.portal, auto_archive: v.autoArchive, archive_after_days: v.archiveDays });
  const existing = (await db.select("task_statuses", { select: "name" })).map(s => str(s.name));
  await db.upsert("task_statuses", v.statuses.map((name, i) => ({ name, sort_order: i + 1, ...(existing.includes(name) ? {} : { is_done: false }) })), "name");
  const gone = existing.filter(n => !v.statuses.includes(n));
  for (const name of gone) await db.remove("task_statuses", { name: eq(name) }); // refused by the database while tasks still use the status
}

// ---- invoicing / email / organisation / notifications -----------------------------------------

async function loadInvoicing() {
  const r = await first("invoice_settings"); if (!r) return null;
  return { prefix: str(r.invoice_prefix), next: num(r.next_number, 1), vat: num(r.vat_rate, 15), terms: str(r.payment_terms_days, "14"), bank: str(r.bank_name), holder: str(r.account_holder), account: str(r.account_number), branch: str(r.branch_code),
    accountType: str(r.account_type), reference: str(r.payment_reference), lateFee: num(r.late_fee_percent), remindBefore: r.remind_before_due === true, remindAfter: r.chase_overdue === true, eft: r.accept_eft === true, card: r.accept_card === true, footer: str(r.footer_text) };
}
const saveInvoicing = async (v: z.infer<typeof invoicing>) => { await db.upsert("invoice_settings", { id: true, invoice_prefix: v.prefix, next_number: v.next, vat_rate: v.vat, payment_terms_days: Number(v.terms), bank_name: v.bank, account_holder: v.holder,
  account_number: v.account, branch_code: v.branch, account_type: v.accountType, payment_reference: v.reference, late_fee_percent: v.lateFee, remind_before_due: v.remindBefore, chase_overdue: v.remindAfter, accept_eft: v.eft, accept_card: v.card, footer_text: v.footer }); };

async function loadEmail() {
  const r = await first("email_settings"); if (!r) return null;
  return { fromName: str(r.from_name), fromEmail: str(r.from_email), replyTo: str(r.reply_to), bccSelf: r.bcc_self === true, undoSeconds: str(r.undo_send_seconds, "10"), trackOpens: r.track_opens === true };
}
const saveEmail = async (v: z.infer<typeof email>) => { await db.upsert("email_settings", { id: true, from_name: v.fromName, from_email: v.fromEmail, reply_to: v.replyTo, bcc_self: v.bccSelf, undo_send_seconds: Number(v.undoSeconds), track_opens: v.trackOpens }); };

// The panel shows "(GMT+02:00) Africa/Johannesburg"; the database keeps the IANA name.
const TZ_LABELS: Record<string, string> = { "Africa/Johannesburg": "(GMT+02:00) Africa/Johannesburg", UTC: "(GMT+00:00) UTC", "Europe/London": "(GMT+01:00) Europe/London" };
const tzFromLabel = (label: string) => Object.entries(TZ_LABELS).find(([, l]) => l === label)?.[0] ?? (label.split(") ")[1] || "Africa/Johannesburg");
async function loadOrganisation() {
  const r = await first("organisation"); if (!r) return null;
  return { name: str(r.name), registration: str(r.registration_number), vat: str(r.vat_number), industry: str(r.industry), timezone: TZ_LABELS[str(r.timezone)] ?? str(r.timezone), email: str(r.contact_email), phone: str(r.contact_phone), address: str(r.physical_address) };
}
const saveOrganisation = async (v: z.infer<typeof organisation>) => { await db.upsert("organisation", { id: true, name: v.name, registration_number: v.registration || null, vat_number: v.vat || null, industry: v.industry, timezone: tzFromLabel(v.timezone),
  contact_email: v.email, contact_phone: v.phone, physical_address: v.address }); };

async function loadNotifications() {
  const member = await actingMember(); if (!member) return null;
  const r = await first("user_preferences", { member_id: eq(str(member.id)) }); if (!r) return null;
  return { pauseAll: r.notify_pause_all === true, digest: str(r.notify_digest, "Off"), quiet: r.notify_quiet_hours === true, from: hhmm(r.notify_quiet_from, "18:00"), to: hhmm(r.notify_quiet_to, "07:00"), prefs: (r.notify_events ?? {}) as Record<string, { app: boolean; email: boolean }> };
}
async function saveNotifications(v: z.infer<typeof notifications>) {
  const member = await actingMember();
  if (!member) throw new DbError(409, "Create the first Owner member before saving notification preferences.");
  await db.upsert("user_preferences", { member_id: member.id, notify_pause_all: v.pauseAll, notify_digest: v.digest, notify_quiet_hours: v.quiet, notify_quiet_from: v.from, notify_quiet_to: v.to, notify_events: v.prefs }, "member_id");
}

// ---- automation / services / stages -----------------------------------------------------------

const loadAutomation = async () => (await db.select("automation_rules", { order: "created_at.asc" })).map(r => ({ id: str(r.id), name: str(r.name), trigger: str(r.trigger_event), action: str(r.action), delay: num(r.delay_days), enabled: r.enabled === true }));
const loadServices = async () => (await db.select("services", { order: "sort_order.asc,created_at.asc" })).map(r => ({ id: str(r.id), name: str(r.name), description: str(r.description), setup: num(r.setup_fee), monthly: num(r.monthly_fee), active: r.active === true, projects: Array.isArray(r.projects) ? r.projects.map(x => str(x)).filter(Boolean) : [] }));
const loadStages = async () => (await db.select("pipeline_stages", { order: "sort_order.asc" })).map(r => ({ id: str(r.name), name: str(r.name), probability: num(r.probability), color: str(r.color, "#8e9a9c"), kind: str(r.kind, "open") }));

/** Stages are keyed by name: the UI keeps a stage's original name as its id, so a rename is an update, not a new stage. */
async function saveStages(body: ListBody): Promise<Map<string, string>> {
  const existing = new Set((await db.select("pipeline_stages", { select: "name" })).map(r => str(r.name)));
  const finalName = new Map<string, string>();
  for (const item of body.upsert) {
    const id = str(item.id), name = str(item.name), fields = { probability: num(item.probability), color: str(item.color) };
    if (existing.has(id)) { await db.update("pipeline_stages", { name: eq(id) }, { ...fields, name }); existing.delete(id); }
    else await db.insert("pipeline_stages", { name, ...fields, kind: "open" });
    existing.add(name); finalName.set(id, name);
  }
  for (const id of body.remove) await db.remove("pipeline_stages", { name: eq(id) }); // refused while opportunities use the stage
  for (const [index, id] of body.order.entries()) await db.update("pipeline_stages", { name: eq(finalName.get(id) ?? id) }, { sort_order: index + 1 });
  return finalName;
}

// ---- roles and members ------------------------------------------------------------------------

const roleKey = (r: Row) => (r.is_system === true ? str(r.name).toLowerCase() : str(r.id));
async function loadRoles() {
  const [roles, grants] = await Promise.all([db.select("roles"), db.select("role_permissions")]);
  const rank = (r: Row) => { const i = (SYSTEM_ROLES as readonly string[]).indexOf(str(r.name)); return r.is_system === true && i >= 0 ? i : 100; };
  return [...roles].sort((a, b) => rank(a) - rank(b) || str(a.created_at).localeCompare(str(b.created_at))).map(r => ({
    id: roleKey(r), name: str(r.name), description: str(r.description), system: r.is_system === true,
    perms: Object.fromEntries(MODULES.map(m => { const g = grants.find(x => x.role_id === r.id && x.module === m); return [m, { view: g?.can_view === true, create: g?.can_create === true, edit: g?.can_edit === true, delete: g?.can_delete === true }]; })),
  }));
}
async function saveRoles(body: ListBody): Promise<Map<string, string>> {
  const created = new Map<string, string>();
  const all = await db.select("roles", { select: "id,name,is_system" });
  const byKey = new Map(all.map(r => [roleKey(r), str(r.id)]));
  for (const item of body.upsert) {
    const key = str(item.id), perms = item.perms as z.infer<typeof permsSchema>;
    let roleId = byKey.get(key);
    if (!roleId) { const made = (await db.insert("roles", { name: str(item.name), description: str(item.description), is_system: false }))[0]; roleId = str(made?.id); created.set(key, roleId); }
    else if (!(SYSTEM_ROLES as readonly string[]).some(n => n.toLowerCase() === key)) await db.update("roles", { id: eq(roleId) }, { name: str(item.name), description: str(item.description) });
    if (key === "owner") continue; // the Owner always has full access
    await db.upsert("role_permissions", MODULES.map(m => { const p = perms[m] ?? { view: false, create: false, edit: false, delete: false };
      return { role_id: roleId, module: m, can_view: p.view, can_create: p.view && p.create, can_edit: p.view && p.edit, can_delete: p.view && p.delete }; }), "role_id,module");
  }
  const gone = body.remove.filter(isUuid); // system roles use name ids and are never removed
  if (gone.length) await db.remove("roles", { id: inList(gone) }); // refused while people still hold the role
  return created;
}

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join("") || "?";
const lastActive = (value: unknown, now = new Date()) => {
  if (!value) return "Never";
  const days = Math.floor((now.getTime() - new Date(str(value)).getTime()) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`;
};
async function loadMembers() {
  const [members, roles] = await Promise.all([db.select("members", { order: "created_at.asc" }), db.select("roles", { select: "id,name" })]);
  const name = new Map(roles.map(r => [str(r.id), str(r.name)]));
  return members.map(m => ({ id: str(m.id), name: str(m.full_name), email: str(m.email), role: name.get(str(m.role_id)) ?? "Member", status: str(m.status, "Invited"), last: lastActive(m.last_active_at) }));
}
async function saveMembers(body: ListBody): Promise<Map<string, string>> {
  const roles = await db.select("roles", { select: "id,name" });
  const roleId = (n: string) => str(roles.find(r => str(r.name) === n)?.id ?? roles.find(r => str(r.name) === "Member")?.id);
  const ownerRole = roles.find(r => str(r.name) === "Owner");
  const gone = body.remove.filter(isUuid);
  if (gone.length && ownerRole && (await db.select("members", { id: inList(gone), role_id: eq(str(ownerRole.id)), select: "id" })).length) throw new DbError(409, "The Owner cannot be removed.");
  const ids = await applyList("members", { ...body, remove: [] }, m => ({ full_name: str(m.name), email: str(m.email).trim(), initials: initialsOf(str(m.name)), role_id: roleId(str(m.role)), status: str(m.status) }));
  if (gone.length) await db.remove("members", { id: inList(gone) });
  return ids;
}

// ---- integrations -----------------------------------------------------------------------------

async function loadIntegrations() { return Object.fromEntries((await db.select("integration_connections")).map(r => [str(r.integration_key), str(r.connected_at)])); }
async function saveIntegrations(body: { upsert: Record<string, string>; remove: string[] }) {
  const rows = Object.entries(body.upsert).map(([integration_key, connected_at]) => ({ integration_key, connected_at }));
  if (rows.length) await db.upsert("integration_connections", rows, "integration_key");
  for (const key of body.remove) await db.remove("integration_connections", { integration_key: eq(key) });
}

// ---- audit ------------------------------------------------------------------------------------

export async function loadAudit(): Promise<AuditEntry[]> {
  return (await db.select("audit_log", { order: "occurred_at.desc,id.desc", limit: "500" })).map(r => ({ id: str(r.id), time: str(r.occurred_at), actor: str(r.actor_name), area: str(r.area), action: str(r.action) }));
}
export async function addAudit(entry: { area: string; action: string; actor?: string }) {
  await db.insert("audit_log", { actor_name: entry.actor || "Oak & Pixel Admin", area: entry.area.slice(0, 80), action: entry.action.slice(0, 500) });
}
export const auditSchema = z.object({ area: z.string().min(1).max(80), action: z.string().min(1).max(500) });

// ---- entry points -----------------------------------------------------------------------------

const LOADERS: Record<SettingKey, () => Promise<unknown>> = {
  project: loadProject, invoicing: loadInvoicing, email: loadEmail, notifications: loadNotifications, organisation: loadOrganisation,
  automation: loadAutomation, services: loadServices, stages: loadStages, members: loadMembers, roles: loadRoles, integrations: loadIntegrations,
};

/** Every Settings value that exists in the database. A key is left out when its row has not been created yet, so the panel keeps its defaults. */
export async function loadSettings(): Promise<Record<string, unknown>> {
  const entries = await Promise.all(SETTING_KEYS.map(async key => {
    try { return [key, await LOADERS[key]()] as const; } catch (error) { console.error(`[crm] settings "${key}" could not be read`, error); return [key, null] as const; }
  }));
  return Object.fromEntries(entries.filter(([, value]) => value !== null));
}

/** Save one panel's change. Returns its canonical value, plus the real id for every temporary id the browser used. */
export async function saveSetting(key: SettingKey, body: unknown): Promise<{ value: unknown; ids: Record<string, string> }> {
  const b = body as never;
  let ids = new Map<string, string>();
  switch (key) {
    case "project": await saveProject((b as { value: z.infer<typeof project> }).value); break;
    case "invoicing": await saveInvoicing((b as { value: z.infer<typeof invoicing> }).value); break;
    case "email": await saveEmail((b as { value: z.infer<typeof email> }).value); break;
    case "notifications": await saveNotifications((b as { value: z.infer<typeof notifications> }).value); break;
    case "organisation": await saveOrganisation((b as { value: z.infer<typeof organisation> }).value); break;
    case "automation": ids = await applyList("automation_rules", b, i => ({ name: str(i.name), trigger_event: str(i.trigger), action: str(i.action), delay_days: num(i.delay), enabled: i.enabled === true })); break;
    case "services": ids = await applyList("services", b, i => ({ name: str(i.name), description: str(i.description), setup_fee: num(i.setup), monthly_fee: num(i.monthly), active: i.active === true, projects: (Array.isArray(i.projects) ? i.projects : []).map(x => str(x).trim()).filter(Boolean) })); await reorder("services", (b as ListBody).order, ids); break;
    case "stages": ids = await saveStages(b); break;
    case "members": ids = await saveMembers(b); break;
    case "roles": ids = await saveRoles(b); break;
    case "integrations": await saveIntegrations(b); break;
  }
  return { value: await LOADERS[key](), ids: Object.fromEntries(ids) };
}
