import { NextResponse } from "next/server";
import { respond } from "@/_lib/crm-http";
import { parseEvent, receiveEmail, verifySignature } from "@/_lib/crm-inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Resend's "email.received" webhook. Open to the password gate (see proxy.ts) because Resend cannot sign in;
 * the Svix signature, checked against RESEND_WEBHOOK_SECRET, is what proves the request is Resend's.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Inbound email is not set up." }, { status: 503 });

  const body = await request.text(); // the signature covers the exact bytes, so never re-serialise
  const ok = verifySignature(body, {
    id: request.headers.get("svix-id") ?? "", timestamp: request.headers.get("svix-timestamp") ?? "", signature: request.headers.get("svix-signature") ?? "",
  }, secret);
  if (!ok) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });

  const event = parseEvent(body);
  if (!event) return NextResponse.json({ error: "Unreadable event." }, { status: 400 });
  if (!event.delivery) return NextResponse.json({ ignored: event.type || true }); // other event types are not for us

  // A failure answers with an error status so Resend retries (it tries again for about a day).
  return respond(async () => ({ result: await receiveEmail(event.delivery!) }));
}
