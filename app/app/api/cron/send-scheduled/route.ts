import { NextResponse } from "next/server";
import { cronAuth } from "@/_lib/cron-auth";
import { respond } from "@/_lib/crm-http";
import { EmailNotConfiguredError } from "@/_lib/crm-invoice";
import { sendDue } from "@/_lib/crm-schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Sends the scheduled emails that have come due. Called every few minutes by a GitHub Actions schedule
 * (.github/workflows/send-scheduled.yml), with a once-a-day Vercel cron (app/vercel.json) as a backstop in case
 * GitHub skips runs. Vercel sends CRON_SECRET as a Bearer token on its own cron calls. Outside the password gate on purpose; it proves itself with CRON_SECRET.
 * Add `?dry=1` to see what is due without sending.
 */
export async function GET(request: Request) {
  const auth = cronAuth(request);
  if (auth === "not-configured") return NextResponse.json({ error: "cron-not-configured" }, { status: 503 });
  if (auth === "unauthorized") return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  try {
    return NextResponse.json(await sendDue(new Date(), dry), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof EmailNotConfiguredError) return NextResponse.json({ error: "email-not-configured" }, { status: 503 });
    return respond(async () => { throw error; });
  }
}
