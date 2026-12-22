import { respond } from "@/_lib/crm-http";
import { listAudits } from "@/_lib/crm-audits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() { return respond(() => listAudits()); }
