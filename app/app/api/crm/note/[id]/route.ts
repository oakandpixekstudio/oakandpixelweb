import { badRequest, respond } from "@/_lib/crm-http";
import { bodySchema, deleteNote, editNote } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);

export async function PATCH(request: Request, { params }: Ctx<{ id: string }>) {
  const parsed = bodySchema.safeParse(await json(request));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Write something first.");
  return respond(async () => editNote((await params).id, parsed.data.body));
}
export async function DELETE(_r: Request, { params }: Ctx<{ id: string }>) { return respond(async () => deleteNote((await params).id)); }
