import { NextResponse } from "next/server";
import { badRequest, respond } from "@/_lib/crm-http";
import { isFileScope, listFiles, startSchema, startUpload } from "@/_lib/crm-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);
const bad = () => NextResponse.json({ error: "Unknown record type." }, { status: 400 });

export async function GET(_r: Request, { params }: Ctx<{ scope: string; id: string }>) {
  const { scope, id } = await params;
  return isFileScope(scope) ? respond(() => listFiles(scope, id)) : bad();
}
/** Starts an upload: returns the address the browser sends the bytes to. */
export async function POST(request: Request, { params }: Ctx<{ scope: string; id: string }>) {
  const { scope, id } = await params;
  if (!isFileScope(scope)) return bad();
  const parsed = startSchema.safeParse(await json(request));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Check the file and try again.");
  return respond(() => startUpload(scope, id, parsed.data));
}
