import { respond } from "@/_lib/crm-http";
import { deleteFile, downloadLink } from "@/_lib/crm-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Returns a one-minute download link. */
export async function GET(_r: Request, { params }: Ctx) { return respond(async () => downloadLink((await params).id)); }
export async function DELETE(_r: Request, { params }: Ctx) { return respond(async () => { await deleteFile((await params).id); return { ok: true }; }); }
