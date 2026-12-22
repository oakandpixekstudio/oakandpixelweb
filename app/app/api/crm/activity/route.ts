import { respond } from "@/_lib/crm-http";
import { recentActivity } from "@/_lib/crm-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The Overview feed: the latest events across the workspace. */
export async function GET() { return respond(() => recentActivity()); }
