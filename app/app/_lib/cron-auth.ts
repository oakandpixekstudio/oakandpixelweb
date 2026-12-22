import { timingSafeEqual } from "node:crypto";

/** Vercel Cron and our own scheduled jobs prove themselves with `Authorization: Bearer <CRON_SECRET>`. */
export function cronAuth(request: Request): "ok" | "not-configured" | "unauthorized" {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) return "not-configured";
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted) ? "ok" : "unauthorized";
}
