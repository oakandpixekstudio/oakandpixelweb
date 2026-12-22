import { NextResponse } from "next/server";
import { badRequest, respond } from "@/_lib/crm-http";
import { DeliveryError, EmailNotConfiguredError, sendInvoice, sendSchema } from "@/_lib/crm-invoice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Email the invoice, as a PDF, to the addresses in the body. Needs RESEND_API_KEY. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = sendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Check the email details and try again.");
  const { id } = await params;
  try {
    return NextResponse.json(await sendInvoice(id, parsed.data), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof EmailNotConfiguredError) return NextResponse.json({ error: "email-not-configured" }, { status: 503 });
    if (error instanceof DeliveryError) return NextResponse.json({ error: "The email could not be delivered.", reason: error.reason }, { status: error.status === 422 ? 422 : 502 });
    return respond(async () => { throw error; });
  }
}
