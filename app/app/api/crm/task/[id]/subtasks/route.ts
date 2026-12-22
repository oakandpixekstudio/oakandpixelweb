import { badRequest, respond } from "@/_lib/crm-http";
import { addSubtask, labelSchema, listSubtasks } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };
const json = async (r: Request) => r.json().catch(() => null);

export async function GET(_r: Request, { params }: Ctx<{ id: string }>) { return respond(async () => listSubtasks((await params).id)); }
export async function POST(request: Request, { params }: Ctx<{ id: string }>) {
  const parsed = labelSchema.safeParse(await json(request));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Write something first.");
  return respond(async () => addSubtask((await params).id, parsed.data.label));
}
