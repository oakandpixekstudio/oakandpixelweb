import { z } from "zod";
import { DbError, db, eq } from "./crm-db";
import { DeliveryError, EmailNotConfiguredError } from "./crm-invoice";
import { isUuid } from "./crm-map";
import { loadSettings } from "./crm-settings";

/**
 * Sending a message from the CRM (a reply, a forward or a new email) through Resend.
 * The screen records the sent copy itself once this succeeds; this module only delivers.
 */

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Attachments travel inside the request, and the hosting platform caps a request at about 4.5 MB. */
export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const address = z.string().trim().email("Check the email addresses and try again.").max(254);

export const mailSchema = z.object({
  requestId: z.string().uuid(),
  to: z.array(address).max(50), cc: z.array(address).max(50).default([]), bcc: z.array(address).max(50).default([]),
  subject: z.string().trim().min(1).max(300),
  html: z.string().max(500_000),
  replyToId: z.string().uuid().optional(),
  attachments: z.array(z.object({ name: z.string().trim().min(1).max(200), type: z.string().max(120).default(""), base64: z.string().max(4_400_000) })).max(10).default([]),
}).refine(m => m.to.length + m.cc.length + m.bcc.length > 0, { message: "Add at least one recipient." })
  .refine(m => m.attachments.reduce((sum, a) => sum + Math.floor(a.base64.length * 3 / 4), 0) <= MAX_ATTACHMENT_BYTES, { message: "Attachments can be up to 3 MB in total for now." });
export type MailInput = z.infer<typeof mailSchema>;

/**
 * The editor can leave images that only make sense inside the CRM (received emails show their pictures through
 * a CRM-only link). The recipient could never load those, so they are dropped from what goes out.
 */
export function stripCrmImages(html: string): string {
  return html.replace(/<img\b[^>]*\bsrc\s*=\s*["']?\/api\/crm\/[^>]*>/gi, "");
}

export type InlineImage = { filename: string; content: string; content_id: string; content_type: string };

/**
 * Pictures pasted or uploaded into a message (the signature banner is one) are saved inside it as data: URIs. Gmail and
 * Outlook refuse to show those, and a big one pushes the message past Gmail's clipping size. So each one goes out as an
 * inline attachment and the message points at it with cid:, which every mail app shows. The saved copy keeps the original.
 */
export function inlineDataImages(html: string): { html: string; images: InlineImage[] } {
  const images: InlineImage[] = [], seen = new Map<string, string>();
  const out = html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+?)\2/gi, (_m, head: string, quote: string, type: string, data: string) => {
    const content = data.replace(/\s+/g, ""), key = `${type}:${content}`;
    let cid = seen.get(key);
    if (!cid) {
      cid = `inline-${images.length + 1}@oakandpixel`; seen.set(key, cid);
      const ext = type.split("/")[1].replace(/\+.*/, "") || "png";
      images.push({ filename: `image-${images.length + 1}.${ext}`, content, content_id: cid, content_type: type });
    }
    return `${head}${quote}cid:${cid}${quote}`;
  });
  return { html: out, images };
}

/** Plain-text alternative for mail apps that do not show HTML. */
export function textVersion(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The In-Reply-To and References headers that keep a reply in the same conversation in the other person's mail app. */
export function threadHeaders(messageId: string, references: string): Record<string, string> | undefined {
  const id = messageId.trim();
  if (!id || id.startsWith("resend:")) return undefined; // a made-up id is not one the other side has seen
  const chain = [...references.split(/\s+/).filter(Boolean), id].filter((v, i, all) => all.indexOf(v) === i).slice(-20);
  return { "In-Reply-To": id, References: chain.join(" ") };
}

export type ResendMail = Record<string, unknown>;

export function buildPayload(input: MailInput, sender: { name: string; address: string; replyTo: string; bccSelf: boolean }, headers?: Record<string, string>): ResendMail {
  const inline = inlineDataImages(stripCrmImages(input.html));
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2933">${inline.html}</div>`;
  const bcc = Array.from(new Set([...input.bcc, ...(sender.bccSelf ? [sender.address] : [])]));
  return {
    from: `${sender.name} <${sender.address}>`, to: input.to,
    ...(input.cc.length ? { cc: input.cc } : {}), ...(bcc.length ? { bcc } : {}), ...(sender.replyTo ? { reply_to: sender.replyTo } : {}),
    subject: input.subject, html, text: textVersion(html), ...(headers ? { headers } : {}),
    ...(input.attachments.length || inline.images.length ? { attachments: [...input.attachments.map(a => ({ filename: a.name, content: a.base64 })), ...inline.images] } : {}),
  };
}

export type Sender = { name: string; address: string; replyTo: string; bccSelf: boolean };

/** Who the mail comes from, as set under Settings → Email. */
export async function loadSender(): Promise<Sender> {
  const all = obj(await loadSettings());
  const settings = obj(all.email), org = obj(all.organisation);
  const address = str(settings.fromEmail) || str(org.email);
  if (!address) throw new DeliveryError(422, "Set a sending address under Settings → Email first.");
  return { name: str(settings.fromName) || str(org.name) || "Oak & Pixel Studio", address, replyTo: str(settings.replyTo), bccSelf: settings.bccSelf === true };
}

/** Deliver one message. Throws DeliveryError with Resend's own wording if it refuses. */
export async function sendMail(input: MailInput): Promise<{ sent: true }> {
  let headers: Record<string, string> | undefined;
  if (input.replyToId) {
    if (!isUuid(input.replyToId)) throw new DbError(404, "The message you are replying to was not found");
    const original = (await db.select("email_messages", { id: eq(input.replyToId), select: "message_id_header,references_header", limit: "1" }))[0];
    if (original) headers = threadHeaders(str(original.message_id_header), str(original.references_header));
  }

  return deliverMail(input, headers);
}

/** The delivery itself. `input.requestId` is the idempotency key, so a repeat of the same request never sends twice. */
export async function deliverMail(input: MailInput, headers?: Record<string, string>): Promise<{ sent: true }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new EmailNotConfiguredError();
  const payload = buildPayload(input, await loadSender(), headers);
  const response = await fetch(`${process.env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `mail-send-${input.requestId}` },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => ({}))) as { message?: string };
    console.error("[crm] email refused", response.status, detail.message);
    throw new DeliveryError(response.status, (detail.message || "The email service refused the message.").slice(0, 240));
  }
  return { sent: true };
}
