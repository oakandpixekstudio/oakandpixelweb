import { NextResponse } from "next/server";
import { badRequest, respond } from "@/_lib/crm-http";
import { DeliveryError, EmailNotConfiguredError } from "@/_lib/crm-invoice";
import { mailSchema, sendMail } from "@/_lib/crm-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Send a message from the Emails page (reply, forward or new). Needs RESEND_API_KEY. */
export async function POST(request: Request) {
  const parsed = mailSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Check the message and try again.");
  try {
    return NextResponse.json(await sendMail(parsed.data), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof EmailNotConfiguredError) return NextResponse.json({ error: "email-not-configured" }, { status: 503 });
    if (error instanceof DeliveryError) return NextResponse.json({ error: "The email could not be delivered.", reason: error.reason }, { status: error.status === 422 ? 422 : 502 });
    return respond(async () => { throw error; });
  }
}
