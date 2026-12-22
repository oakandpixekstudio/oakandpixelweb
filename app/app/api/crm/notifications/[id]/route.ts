import { badRequest, respond } from "@/_lib/crm-http";
import { isUuid } from "@/_lib/crm-map";
import { markNotificationRead } from "@/_lib/crm-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Mark one notification read, or every one when the id is "all". */
export async function PATCH(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id !== "all" && !isUuid(id)) return badRequest("Unknown notification.");
  return respond(() => markNotificationRead(id));
}
