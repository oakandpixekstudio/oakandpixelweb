import { respond } from "@/_lib/crm-http";
import { listNotifications } from "@/_lib/crm-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The bell's list, newest first. The browser asks again after a change that may have created one. */
export const GET = () => respond(listNotifications);
