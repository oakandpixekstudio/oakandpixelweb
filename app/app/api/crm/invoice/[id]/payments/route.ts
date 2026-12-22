import { badRequest, respond } from "@/_lib/crm-http";
import { addPayment, listPayments, paymentSchema } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);

export async function GET(_r: Request, { params }: Ctx<{ id: string }>) { return respond(async () => listPayments((await params).id)); }
export async function POST(request: Request, { params }: Ctx<{ id: string }>) {
  const parsed = paymentSchema.safeParse(await json(request));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Check the payment details.");
  return respond(async () => addPayment((await params).id, parsed.data));
}
