import { badRequest, respond } from "@/_lib/crm-http";
import { isSettingKey, parseSetting, saveSetting } from "@/_lib/crm-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Save one Settings panel. Returns the panel's value as stored, so the screen can adopt database ids. */
export async function PUT(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!isSettingKey(key)) return badRequest("Unknown setting.");
  const parsed = parseSetting(key, await request.json().catch(() => null));
  if (!parsed.success) return badRequest("The setting is not valid.");
  return respond(() => saveSetting(key, parsed.data));
}
