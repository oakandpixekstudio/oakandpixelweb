import { NextResponse } from "next/server";
import { badRequest, respond } from "@/_lib/crm-http";
import { addNote, bodySchema, isNoteScope, listNotes } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);

const bad = () => NextResponse.json({ error: "Unknown record type." }, { status: 400 });

export async function GET(_r: Request, { params }: Ctx<{ scope: string; id: string }>) {
  const { scope, id } = await params;
  return isNoteScope(scope) ? respond(() => listNotes(scope, id)) : bad();
}
export async function POST(request: Request, { params }: Ctx<{ scope: string; id: string }>) {
  const { scope, id } = await params;
  if (!isNoteScope(scope)) return bad();
  const parsed = bodySchema.safeParse(await json(request));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Write something first.");
  return respond(() => addNote(scope, id, parsed.data.body));
}
