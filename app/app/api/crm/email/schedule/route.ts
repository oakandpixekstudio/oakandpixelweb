import { badRequest, respond } from "@/_lib/crm-http";
import { scheduleMail, scheduleSchema } from "@/_lib/crm-schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Save a message to be sent later (Send later). The scheduled-send job delivers it when its time comes. */
export async function POST(request: Request) {
  const parsed = scheduleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Check the message and try again.");
  return respond(() => scheduleMail(parsed.data));
}
