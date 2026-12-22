import { NextResponse } from "next/server";
import { cronAuth } from "@/_lib/cron-auth";
import { respond } from "@/_lib/crm-http";
import { runDaily } from "@/_lib/crm-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called once a day by Vercel Cron (vercel.json). It is outside the password gate on purpose, so it
 * proves itself instead: Vercel sends `Authorization: Bearer <CRON_SECRET>`. With no secret set it
 * refuses everything. Add `?dry=1` to see what it would do without doing it.
 */
export async function GET(request: Request) {
  const auth = cronAuth(request);
  if (auth === "not-configured") return NextResponse.json({ error: "cron-not-configured" }, { status: 503 });
  if (auth === "unauthorized") return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const dryRun = new URL(request.url).searchParams.get("dry") === "1";
  return respond(() => runDaily({ dryRun }));
}
