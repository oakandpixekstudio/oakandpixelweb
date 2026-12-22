import { createHmac, timingSafeEqual } from "node:crypto";
import { DbError, db, eq } from "./crm-db";
import { draftsFor, emit } from "./crm-notify";
import { logActivity } from "./crm-related";

/**
 * Inbound email through Resend. Resend posts a small "email.received" webhook (sender, subject, attachment names,
 * but not the body); we check its signature, fetch the full message, match the sender to a client, and file it
 * in the Inbox. Resend retries failed deliveries, so everything here is safe to run twice.
 */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const strings = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

// ---- signature --------------------------------------------------------------------------------

export type SvixHeaders = { id: string; timestamp: string; signature: string };
const TOLERANCE_SECONDS = 300;

/**
 * Resend signs webhooks with Svix: HMAC-SHA256 over `${id}.${timestamp}.${body}`, keyed with the base64 part of
 * the `whsec_` secret. The header can hold several space-separated `v1,<base64>` signatures (during key rotation).
 */
export function verifySignature(body: string, headers: SvixHeaders, secret: string, nowMs = Date.now()): boolean {
  const seconds = Number(headers.timestamp);
  if (!headers.id || !secret || !Number.isFinite(seconds) || Math.abs(nowMs / 1000 - seconds) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const expected = createHmac("sha256", key).update(`${headers.id}.${headers.timestamp}.${body}`).digest();
  return headers.signature.split(" ").some(part => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

// ---- reading the message ----------------------------------------------------------------------

/** "Ada Lovelace <ada@example.com>" -> name and address. A bare address has no name. */
export function parseSender(headerFrom: string, fallbackAddress: string): { name: string; address: string } {
  const text = headerFrom || fallbackAddress;
  const angle = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(text);
  const address = (angle ? angle[2] : text).trim().toLowerCase() || fallbackAddress.trim().toLowerCase();
  return { name: angle ? angle[1].trim() : "", address };
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " " };

/** Plain text from an HTML body, for messages that arrive without a text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp);/g, m => ENTITIES[m])
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const previewOf = (body: string) => body.replace(/\s+/g, " ").trim().slice(0, 90);

type Received = {
  id: string; from: string; to: string[]; cc: string[]; subject: string; text: string; html: string; messageId: string;
  headers: Record<string, string>; createdAt: string; attachments: { filename: string; contentType: string; size: number }[];
};

async function fetchReceived(emailId: string): Promise<Received> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new DbError(503, "RESEND_API_KEY is not set, so received email cannot be read.");
  const response = await fetch(`${process.env.RESEND_API_BASE || "https://api.resend.com"}/emails/receiving/${encodeURIComponent(emailId)}?html_format=cid`, {
    headers: { Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new DbError(502, `Resend could not return the email (${response.status}).`);
  const m = (await response.json()) as Row;
  const headers = Object.fromEntries(Object.entries((m.headers ?? {}) as Row).map(([k, v]) => [k.toLowerCase(), str(v)]));
  return {
    id: emailId, from: str(m.from), to: strings(m.to), cc: strings(m.cc), subject: str(m.subject), text: str(m.text), html: str(m.html), messageId: str(m.message_id), headers, createdAt: str(m.created_at),
    attachments: (Array.isArray(m.attachments) ? m.attachments : []).map((a: Row) => ({ filename: str(a.filename) || "attachment", contentType: str(a.content_type), size: Number(a.size) || 0 })),
  };
}

/** The client whose contact has this address, if any. Addresses are compared case-insensitively. */
export async function clientForAddress(address: string): Promise<{ id: string; name: string } | null> {
  const wanted = address.trim().toLowerCase();
  if (!wanted) return null;
  const [clients, contacts] = await Promise.all([db.select("clients", { select: "id,name,contact_email" }), db.select("client_contacts", { select: "client_id,email" })]);
  const direct = clients.find(c => str(c.contact_email).trim().toLowerCase() === wanted);
  const viaContact = direct ? undefined : contacts.find(c => str(c.email).trim().toLowerCase() === wanted);
  const hit = direct ?? clients.find(c => str(c.id) === str(viaContact?.client_id));
  return hit ? { id: str(hit.id), name: str(hit.name) } : null;
}

// ---- filing it --------------------------------------------------------------------------------

export type Delivery = { emailId: string; from?: string };

/** Fetch and file one received email. Returns "stored" or "duplicate". */
export async function receiveEmail(delivery: Delivery): Promise<"stored" | "duplicate"> {
  const mail = await fetchReceived(delivery.emailId);
  const messageId = mail.messageId || `resend:${delivery.emailId}`;
  if ((await db.select("email_messages", { message_id_header: eq(messageId), select: "id", limit: "1" }))[0]) return "duplicate";

  const sender = parseSender(mail.headers.from ?? "", mail.from || delivery.from || "");
  const client = await clientForAddress(sender.address);
  const body = (mail.text.trim() || htmlToText(mail.html)).slice(0, 200_000);
  const row = {
    folder: "Inbox", direction: "inbound", from_name: sender.name || sender.address, from_address: sender.address,
    to_addresses: mail.to, cc_addresses: mail.cc, subject: (mail.subject || "(no subject)").slice(0, 500), preview: previewOf(body), body_text: body,
    unread: true, client_id: client?.id ?? null, link_source: client ? "auto" : null, received_at: mail.createdAt || new Date().toISOString(),
    message_id_header: messageId, in_reply_to: mail.headers["in-reply-to"] || null, references_header: mail.headers.references || null,
  };
  const saved = (await db.insert("email_messages", row))[0];
  const id = str(saved?.id);
  if (mail.attachments.length) {
    await db.insert("email_attachments", mail.attachments.map(a => ({ message_id: id, file_name: a.filename.slice(0, 300), mime_type: a.contentType || null, size_bytes: Math.min(a.size, 26_214_400), scan_state: "skipped" })));
  }
  // Like any other new inbound mail: raise the bell notification and log it. Neither may undo the save.
  try { await emit(draftsFor("emails", undefined, { ...row, id }, client?.name ?? ""), id); } catch (error) { console.error("[inbound] notification skipped", error); }
  await logActivity("email", id, "created", "Email received");
  return "stored";
}

/** The part of the webhook we use. Anything else about the event is ignored. */
export function parseEvent(body: string): { type: string; delivery?: Delivery } | null {
  try {
    const event = JSON.parse(body) as { type?: unknown; data?: { email_id?: unknown; from?: unknown } };
    const type = str(event.type);
    const emailId = str(event.data?.email_id);
    return { type, ...(type === "email.received" && emailId ? { delivery: { emailId, from: str(event.data?.from) } } : {}) };
  } catch { return null; }
}
