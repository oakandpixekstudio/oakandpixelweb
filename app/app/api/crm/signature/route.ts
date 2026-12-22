import { badRequest, respond } from "@/_lib/crm-http";
import { saveSignature } from "@/_lib/crm-service";
import { signatureSchema } from "@/_lib/crm-validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const parsed = signatureSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest("The signature is not valid.");
  return respond(() => saveSignature(parsed.data));
}
