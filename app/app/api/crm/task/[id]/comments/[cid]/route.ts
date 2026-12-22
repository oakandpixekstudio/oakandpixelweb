import { respond } from "@/_lib/crm-http";
import { deleteComment } from "@/_lib/crm-related";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx<T> = { params: Promise<T> };

export async function DELETE(_r: Request, { params }: Ctx<{ id: string; cid: string }>) { return respond(async () => { const { id, cid } = await params; return deleteComment(id, cid); }); }
