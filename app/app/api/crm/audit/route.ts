import { badRequest, respond } from "@/_lib/crm-http";
import { addAudit, auditSchema } from "@/_lib/crm-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Append one line to the audit log. The log is append-only: there is no way to edit or delete here. */
export async function POST(request: Request) {
  const parsed = auditSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest("The audit entry is not valid.");
  return respond(() => addAudit(parsed.data));
}
