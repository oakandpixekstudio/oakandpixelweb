import { NextResponse } from "next/server";
import { respond } from "@/_lib/crm-http";
import { isActivityScope, listActivity } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };

export async function GET(_r: Request, { params }: Ctx<{ scope: string; id: string }>) {
  const { scope, id } = await params;
  return isActivityScope(scope) ? respond(() => listActivity(scope, id)) : NextResponse.json({ error: "Unknown record type." }, { status: 400 });
}
