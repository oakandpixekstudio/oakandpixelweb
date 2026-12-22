import { z } from "zod";
import { DbError, db, eq } from "./crm-db";
import { getObject, putObject, removeObject } from "./crm-assets";
import { clientForAddress } from "./crm-inbound";
import { DeliveryError, EmailNotConfiguredError } from "./crm-invoice";
import { deliverMail, loadSender, mailSchema, stripCrmImages, textVersion, threadHeaders, type MailInput } from "./crm-mail";
import { isUuid, scheduleLabel, zonedInstant } from "./crm-map";
import { emit } from "./crm-notify";
import { logActivity } from "./crm-related";
import { safeName } from "./crm-files";

/**
 * Send later. A scheduled message is an ordinary row in the Scheduled folder with the moment it should go.
 * A job that runs every few minutes (see .github/workflows/send-scheduled.yml) sends whatever has come due.
 * Each send is claimed through mail_send_jobs first, so two overlapping runs never send the same message, and
 * Resend's idempotency key covers a run that dies half-way.
 */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const MAX_ATTEMPTS = 3;
const STALE_MS = 10 * 60_000; // a claim this old belongs to a run that died
const LEAD_MS = 60_000; // must be at least a minute away
const HORIZON_MS = 366 * 86_400_000;

export const scheduleSchema = z.object({
  id: z.string().uuid(),
  sendDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date to send this message."),
  sendTime: z.string().regex(/^\d{2}:\d{2}$/, "Choose a time to send this message."),
  replaces: z.string().uuid().optional(), // the draft or scheduled message being edited
  mail: mailSchema,
});
export type ScheduleInput = z.infer<typeof scheduleSchema>;

/** The instant to send at, or the reason it can't be. */
export function sendAt(date: string, time: string, now = new Date()): { at: Date } | { error: string } {
  const at = zonedInstant(date, time);
  if (!at) return { error: "That date or time is not valid." };
  if (at.getTime() < now.getTime() + LEAD_MS) return { error: "Choose a time in the future." };
  if (at.getTime() > now.getTime() + HORIZON_MS) return { error: "Messages can be scheduled up to a year ahead." };
  return { at };
}

async function removeMessage(id: string) {
  const files = await db.select("email_attachments", { message_id: eq(id), storage_path: "not.is.null", select: "storage_path" });
  await Promise.all(files.map(f => removeObject(str(f.storage_path))));
  await db.remove("email_messages", { id: eq(id) });
}

/** Save a message to go out later. Replaces the draft or scheduled message it was edited from. */
export async function scheduleMail(input: ScheduleInput, now = new Date()): Promise<{ id: string; scheduledFor: string; label: string }> {
  const when = sendAt(input.sendDate, input.sendTime, now);
  if ("error" in when) throw new DbError(422, when.error);
  const { mail } = input;
  const sender = await loadSender();

  let headers: Record<string, string> | undefined;
  if (mail.replyToId && isUuid(mail.replyToId)) {
    const original = (await db.select("email_messages", { id: eq(mail.replyToId), select: "message_id_header,references_header", limit: "1" }))[0];
    if (original) headers = threadHeaders(str(original.message_id_header), str(original.references_header));
  }

  let client: { id: string } | null = null;
  for (const address of [...mail.to, ...mail.cc, ...mail.bcc]) { client = await clientForAddress(address); if (client) break; }

  const html = stripCrmImages(mail.html);
  const text = textVersion(html);
  await db.insert("email_messages", {
    id: input.id, folder: "Scheduled", direction: "outbound", from_name: sender.name, from_address: sender.address,
    to_addresses: mail.to, cc_addresses: mail.cc, bcc_addresses: mail.bcc, subject: mail.subject, preview: text.replace(/\s+/g, " ").slice(0, 90), body_text: text, body_html: html,
    unread: false, client_id: client?.id ?? null, link_source: client ? "auto" : null, scheduled_for: when.at.toISOString(),
    in_reply_to: headers?.["In-Reply-To"] ?? null, references_header: headers?.References ?? null,
  });
  if (mail.attachments.length) {
    const rows: Row[] = [];
    for (const a of mail.attachments) {
      const rowId = crypto.randomUUID(), path = `mail/${input.id}/${rowId}-${safeName(a.name)}`, bytes = Buffer.from(a.base64, "base64");
      await putObject(path, bytes, a.type);
      rows.push({ id: rowId, message_id: input.id, file_name: a.name.slice(0, 300), mime_type: a.type || null, size_bytes: bytes.length, storage_path: path, scan_state: "skipped" });
    }
    await db.insert("email_attachments", rows);
  }

  if (input.replaces && input.replaces !== input.id) {
    const old = (await db.select("email_messages", { id: eq(input.replaces), select: "folder", limit: "1" }))[0];
    if (old && (str(old.folder) === "Drafts" || str(old.folder) === "Scheduled")) await removeMessage(input.replaces);
  }

  const label = scheduleLabel(when.at, now);
  await logActivity("email", input.id, "created", `Email scheduled for ${label}`);
  return { id: input.id, scheduledFor: when.at.toISOString(), label };
}

// ---- sending what is due ----------------------------------------------------------------------

export type Outcome = "sent" | "failed" | "retry" | "skipped";

/** Whether another try could help: the service being busy or down, or the network dropping. A refusal of the message itself will not change. */
export const isTransient = (error: unknown) => !(error instanceof DeliveryError) || error.status === 429 || error.status >= 500;

async function inputFor(row: Row): Promise<MailInput> {
  const id = str(row.id);
  const stored = await db.select("email_attachments", { message_id: eq(id), storage_path: "not.is.null", select: "file_name,mime_type,storage_path" });
  const attachments = await Promise.all(stored.map(async f => ({ name: str(f.file_name), type: str(f.mime_type), base64: (await getObject(str(f.storage_path))).toString("base64") })));
  const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  const body = str(row.body_html) || str(row.body_text).split("\n").map(line => `<div>${line ? escape(line) : "<br>"}</div>`).join("");
  return { requestId: id, to: list(row.to_addresses), cc: list(row.cc_addresses), bcc: list(row.bcc_addresses), subject: str(row.subject) || "(no subject)", html: body, attachments };
}

async function giveUp(row: Row, jobId: string, reason: string, now: Date) {
  await db.update("email_messages", { id: eq(str(row.id)) }, { folder: "Drafts", scheduled_for: null });
  await db.update("mail_send_jobs", { id: eq(jobId) }, { status: "failed", last_error: reason.slice(0, 500), updated_at: now.toISOString() });
  try { await emit([{ type: "email", event: "email", title: "A scheduled email was not sent", body: `${str(row.subject)}: ${reason}`.slice(0, 300), href: "/emails" }], str(row.id)); }
  catch (error) { console.error("[schedule] notification skipped", error); }
}

/** Send one due message. Throws only EmailNotConfiguredError, which stops the whole run. */
export async function sendOne(row: Row, now = new Date()): Promise<Outcome> {
  const id = str(row.id), key = `scheduled-${id}`;
  const existing = (await db.select("mail_send_jobs", { client_message_key: eq(key), limit: "1" }))[0];
  let jobId: string, attempts = 1;
  if (!existing) {
    try { jobId = str((await db.insert("mail_send_jobs", { message_id: id, client_message_key: key, status: "sending", attempts: 1, scheduled_at: row.scheduled_for }))[0]?.id); }
    catch { return "skipped"; } // another run claimed it first
  } else {
    const stale = str(existing.status) === "sending" && now.getTime() - Date.parse(str(existing.updated_at)) > STALE_MS;
    if (str(existing.status) !== "queued" && !stale) return "skipped";
    attempts = Number(existing.attempts) + 1;
    const won = await db.update("mail_send_jobs", { id: eq(str(existing.id)), status: eq(str(existing.status)) }, { status: "sending", attempts, updated_at: now.toISOString() });
    if (!won.length) return "skipped";
    jobId = str(existing.id);
  }

  try {
    await deliverMail(await inputFor(row), str(row.in_reply_to) ? { "In-Reply-To": str(row.in_reply_to), ...(str(row.references_header) ? { References: str(row.references_header) } : {}) } : undefined);
  } catch (error) {
    if (error instanceof EmailNotConfiguredError) {
      await db.update("mail_send_jobs", { id: eq(jobId) }, { status: "queued", attempts: attempts - 1, updated_at: now.toISOString() });
      throw error;
    }
    const reason = error instanceof DeliveryError ? error.reason : "The email service could not be reached.";
    console.error("[schedule] send failed", id, attempts, reason);
    if (isTransient(error) && attempts < MAX_ATTEMPTS) {
      await db.update("mail_send_jobs", { id: eq(jobId) }, { status: "queued", last_error: reason.slice(0, 500), updated_at: now.toISOString() });
      return "retry";
    }
    await giveUp(row, jobId, reason, now);
    return "failed";
  }

  await db.update("email_messages", { id: eq(id) }, { folder: "Sent", sent_at: now.toISOString(), scheduled_for: null });
  await db.update("mail_send_jobs", { id: eq(jobId) }, { status: "sent", smtp_accepted_at: now.toISOString(), last_error: null, updated_at: now.toISOString() });
  await logActivity("email", id, "created", "Email sent");
  return "sent";
}

/** Send everything whose time has come. Safe to call as often as you like. */
export async function sendDue(now = new Date(), dryRun = false): Promise<{ due: number; sent: number; failed: number; retry: number; skipped: number }> {
  const due = await db.select("email_messages", { folder: eq("Scheduled"), scheduled_for: `lte.${now.toISOString()}`, order: "scheduled_for.asc", limit: "20" });
  const result = { due: due.length, sent: 0, failed: 0, retry: 0, skipped: 0 };
  if (dryRun) return result;
  for (const row of due) result[await sendOne(row, now)]++;
  return result;
}
