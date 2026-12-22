import { badRequest, respond } from "@/_lib/crm-http";
import { isEntity, upsertEntity, validId } from "@/_lib/crm-service";
import { parseEntity } from "@/_lib/crm-validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Create or fully update one record. The body is the record as the UI holds it. */
export async function PUT(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  const { entity } = await params;
  if (!isEntity(entity)) return badRequest("Unknown record type.");
  const parsed = parseEntity(entity, await request.json().catch(() => null));
  if (!parsed.success) return badRequest("The record is not valid.");
  const input = parsed.data as { id: string };
  if (!validId(entity, input.id)) return badRequest("The record id is not valid.");
  return respond(() => upsertEntity(entity, input));
}
