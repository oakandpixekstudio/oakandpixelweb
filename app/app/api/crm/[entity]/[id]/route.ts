import { badRequest, respond } from "@/_lib/crm-http";
import { deleteEntity, isEntity, patchEntity, validId } from "@/_lib/crm-service";
import { parsePatch } from "@/_lib/crm-validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ entity: string; id: string }> };

/** Change a few fields of one record (a board move, a task status). */
export async function PATCH(request: Request, { params }: Ctx) {
  const { entity, id } = await params;
  if (!isEntity(entity) || !validId(entity, id)) return badRequest("Unknown record.");
  const parsed = parsePatch(entity, await request.json().catch(() => null));
  if (!parsed.success) return badRequest("The change is not valid.");
  return respond(() => patchEntity(entity, id, parsed.data));
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { entity, id } = await params;
  if (!isEntity(entity) || !validId(entity, id)) return badRequest("Unknown record.");
  return respond(() => deleteEntity(entity, id));
}
