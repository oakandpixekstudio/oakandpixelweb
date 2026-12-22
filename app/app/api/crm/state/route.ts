import { loadState } from "@/_lib/crm-service";
import { respond } from "@/_lib/crm-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everything the workspace shows, in the shapes the UI already uses. */
export const GET = () => respond(loadState);
