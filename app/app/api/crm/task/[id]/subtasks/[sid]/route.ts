import { badRequest, respond } from "@/_lib/crm-http";
import { deleteSubtask, subtaskPatchSchema, updateSubtask } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);

export async function PATCH(request: Request, { params }: Ctx<{ id: string; sid: string }>) {
  const parsed = subtaskPatchSchema.safeParse(await json(request));
  if (!parsed.success) return badRequest("Check the subtask and try again.");
  return respond(async () => { const { id, sid } = await params; return updateSubtask(id, sid, parsed.data); });
}
export async function DELETE(_r: Request, { params }: Ctx<{ id: string; sid: string }>) { return respond(async () => { const { id, sid } = await params; return deleteSubtask(id, sid); }); }
