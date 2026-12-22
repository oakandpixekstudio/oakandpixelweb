import { NextResponse } from "next/server";
import { badRequest, respond } from "@/_lib/crm-http";
import { confirmSchema, confirmUpload, isFileScope } from "@/_lib/crm-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);
const bad = () => NextResponse.json({ error: "Unknown record type." }, { status: 400 });

export async function POST(request: Request, { params }: Ctx<{ scope: string; id: string }>) {
  const { scope, id } = await params;
  if (!isFileScope(scope)) return bad();
  const parsed = confirmSchema.safeParse(await json(request));
  if (!parsed.success) return badRequest("Check the file and try again.");
  return respond(() => confirmUpload(scope, id, parsed.data));
}
