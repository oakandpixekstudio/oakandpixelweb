import { respond } from "@/_lib/crm-http";
import { voidPayment, voidSchema } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);

/** Reverses a payment (it stays in the history, marked reversed). */
export async function DELETE(request: Request, { params }: Ctx<{ id: string; pid: string }>) {
  const reason = voidSchema.safeParse(await json(request));
  return respond(async () => { const { id, pid } = await params; return voidPayment(id, pid, reason.success ? reason.data.reason : ""); });
}
