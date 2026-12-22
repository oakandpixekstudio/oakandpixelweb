import { respond } from "@/_lib/crm-http";
import { deleteAudit, getAudit } from "@/_lib/crm-audits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_r: Request, { params }: Ctx) { return respond(async () => getAudit((await params).id)); }
export async function DELETE(_r: Request, { params }: Ctx) { return respond(async () => { await deleteAudit((await params).id); return { ok: true }; }); }
