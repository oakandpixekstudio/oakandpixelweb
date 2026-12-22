import { db } from "./crm-db";
import { isUuid } from "./crm-map";
import { actingMember } from "./crm-settings";

/**
 * Notifications are written by the server when something worth hearing about happens, so every
 * browser and every future integration sees the same bell. The rules below are pure: they look at a
 * record before and after a save and say which notifications it earns.
 */

type Row = Record<string, unknown>;
type Type = "email" | "invoice" | "task" | "project" | "client" | "pipeline";
/** `event` matches the keys in Settings > Notifications, so a person can switch each one off. */
export type Draft = { type: Type; event: string; title: string; body: string; href: string; entityId?: string };

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
export const rand = (n: number) => `R${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

/** Which notifications does saving `after` (over `before`, which is undefined for a new record) earn? */
export function draftsFor(entity: string, before: Row | undefined, after: Row, clientName: string, wonStages: string[] = ["Won"]): Draft[] {
  const isNew = before === undefined;
  switch (entity) {
    case "clients":
      return isNew ? [{ type: "client", event: "client", title: "New client added", body: str(after.name), href: "/clients" }] : [];
    case "projects":
      return !isNew && str(before.stage) !== str(after.stage)
        ? [{ type: "project", event: "project", title: `Project moved to ${str(after.stage)}`, body: [str(after.name || before.name), clientName].filter(Boolean).join(" · "), href: "/projects/board" }] : [];
    case "opportunities":
      return !isNew && !wonStages.includes(str(before.stage)) && wonStages.includes(str(after.stage))
        ? [{ type: "pipeline", event: "proposal", title: "Opportunity won", body: [clientName || str(after.name), rand(Number(after.value) || 0)].join(" · "), href: "/pipeline" }] : [];
    case "invoices": {
      const number = str(after.invoice_number), was = str(before?.status), now = str(after.status), href = `/invoices/${number}`;
      if (now === "Paid" && was !== "Paid") return [{ type: "invoice", event: "paid", title: `Invoice ${number} paid`, body: `${rand(Number(after.amount_paid) || 0)} received${clientName ? ` from ${clientName}` : ""}`, href }];
      if (now === "Overdue" && was !== "Overdue") return [{ type: "invoice", event: "overdue", title: `Invoice ${number} is overdue`, body: clientName, href }];
      return [];
    }
    case "emails":
      return isNew && str(after.direction) === "inbound" && str(after.folder) === "Inbox"
        ? [{ type: "email", event: "email", title: `New email from ${clientName || str(after.from_name) || "an unknown sender"}`, body: str(after.subject), href: "/emails" }] : [];
    default: return [];
  }
}

/** Save the drafts for the person who uses the workspace, unless they have paused or switched that event off. */
export async function emit(drafts: Draft[], entityId?: string) {
  if (!drafts.length) return;
  const member = await actingMember();
  if (!member) return;
  const prefs = (await db.select("user_preferences", { member_id: `eq.${str(member.id)}`, limit: "1" }))[0];
  if (prefs?.notify_pause_all === true) return;
  const events = (prefs?.notify_events ?? {}) as Record<string, { app?: boolean }>;
  const wanted = drafts.filter(d => events[d.event]?.app !== false);
  if (!wanted.length) return;
  await db.insert("notifications", wanted.map(d => ({ recipient_id: member.id, type: d.type, title: d.title, body: d.body, href: d.href, ...(isUuid(entityId) ? { entity_id: entityId } : {}) })));
}
