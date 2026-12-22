import { DbError, connection, db, eq } from "./crm-db";
import { isUuid } from "./crm-map";
import { addAudit, actingMember } from "./crm-settings";
import { CATEGORIES } from "./audit";
import type { AuditCategory, AuditFinding, AuditResult } from "./audit";

/**
 * Saved website audits. Each run is stored (scores and findings in their own tables, the phone screenshot in
 * the private `crm-files` bucket) so past audits can be listed, reopened and compared.
 */

const BUCKET = "crm-files";
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);

export type AuditSummary = { id: string; url: string; finalUrl: string; preparedFor: string; auditedAt: string; overall: number; source: "lighthouse" | "quick" };

const IMAGE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const EXT: Record<string, string> = { jpeg: "jpg", png: "png", webp: "webp" };

/** Decode a screenshot data URI. Returns null for anything that is not a small image. */
export function decodeScreenshot(dataUri: string | undefined): { bytes: Buffer; type: string; ext: string } | null {
  const m = dataUri ? IMAGE.exec(dataUri) : null;
  if (!m) return null;
  const bytes = Buffer.from(m[2], "base64");
  return bytes.length === 0 || bytes.length > 5 * 1024 * 1024 ? null : { bytes, type: `image/${m[1]}`, ext: EXT[m[1]] };
}

async function storeScreenshot(id: string, dataUri: string | undefined): Promise<string | null> {
  const shot = decodeScreenshot(dataUri);
  if (!shot) return null;
  try {
    const { url, key } = connection();
    const path = `audit/${id}.${shot.ext}`;
    const response = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, {
      method: "POST", signal: AbortSignal.timeout(20_000),
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": shot.type, "x-upsert": "true" },
      body: new Uint8Array(shot.bytes),
    });
    return response.ok ? path : null;
  } catch { return null; }
}

async function removeScreenshot(path: string) {
  try { const { url, key } = connection(); await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, { method: "DELETE", headers: { apikey: key, Authorization: `Bearer ${key}` } }); } catch { /* best effort */ }
}

async function signedScreenshot(path: string): Promise<string | undefined> {
  try {
    const { url, key } = connection();
    const response = await fetch(`${url}/storage/v1/object/sign/${BUCKET}/${path}`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 3600 }) });
    if (!response.ok) return undefined;
    const { signedURL } = (await response.json()) as { signedURL?: string };
    return signedURL ? `${url}/storage/v1${signedURL}` : undefined;
  } catch { return undefined; }
}

/** Link the audit to a client when "Prepared for" is exactly a client's name. */
async function clientIdFor(preparedFor: string | undefined): Promise<string | null> {
  const name = preparedFor?.trim().toLowerCase();
  if (!name) return null;
  const clients = await db.select("clients", { select: "id,name" });
  return str(clients.find(c => str(c.name).trim().toLowerCase() === name)?.id) || null;
}

const hostOf = (value: string) => { try { return new URL(value).hostname; } catch { return value; } };

/** Store a finished audit. Returns its id. */
export async function saveAudit(result: AuditResult): Promise<string> {
  const id = crypto.randomUUID();
  const screenshotPath = await storeScreenshot(id, result.screenshot);
  try {
    await db.insert("website_audits", {
      id, url: result.url, final_url: result.finalUrl, prepared_for: result.preparedFor || null, client_id: await clientIdFor(result.preparedFor),
      audited_at: result.auditedAt, source: result.source, notice: result.notice || null, overall: Math.round(result.overall),
      passed: result.passed, total: result.total, response_ms: Math.round(result.responseMs), html_bytes: Math.round(result.htmlBytes),
      strengths: result.strengths, metrics: result.metrics ?? [], brand_review: result.brandReview ?? null, screenshot_path: screenshotPath,
      created_by: (await actingMember())?.id ?? null,
    });
    await db.insert("website_audit_scores", CATEGORIES.map(category => ({ audit_id: id, category, score: Math.round(result.scores[category] ?? 0) })));
    if (result.findings.length) await db.insert("website_audit_findings", result.findings.map((f, position) => ({ audit_id: id, position, category: f.category, severity: f.severity, message: f.message, fix: f.fix ?? null, verify: f.verify ?? null })));
  } catch (error) {
    await db.remove("website_audits", { id: eq(id) }).catch(() => undefined); // scores and findings go with it
    if (screenshotPath) await removeScreenshot(screenshotPath);
    throw error;
  }
  await addAudit({ area: "Website Audit", action: `Audited ${hostOf(result.finalUrl)} (score ${Math.round(result.overall)})` }).catch(() => undefined);
  return id;
}

export async function listAudits(): Promise<AuditSummary[]> {
  return (await db.select("website_audits", { select: "id,url,final_url,prepared_for,audited_at,overall,source", order: "audited_at.desc", limit: "50" })).map(r => ({
    id: str(r.id), url: str(r.url), finalUrl: str(r.final_url), preparedFor: str(r.prepared_for), auditedAt: str(r.audited_at), overall: num(r.overall), source: r.source === "lighthouse" ? "lighthouse" : "quick",
  }));
}

export async function getAudit(id: string): Promise<AuditResult & { id: string }> {
  if (!isUuid(id)) throw new DbError(404, "Audit not found");
  const row = (await db.select("website_audits", { id: eq(id), limit: "1" }))[0];
  if (!row) throw new DbError(404, "Audit not found");
  const [scoreRows, findingRows] = await Promise.all([
    db.select("website_audit_scores", { audit_id: eq(id) }),
    db.select("website_audit_findings", { audit_id: eq(id), order: "position.asc" }),
  ]);
  const scores = Object.fromEntries(CATEGORIES.map(c => [c, num(scoreRows.find(s => s.category === c)?.score)])) as Record<AuditCategory, number>;
  const findings = findingRows.map((f): AuditFinding => ({ category: f.category as AuditCategory, severity: f.severity as AuditFinding["severity"], message: str(f.message), ...(f.fix ? { fix: str(f.fix) } : {}), ...(f.verify ? { verify: str(f.verify) } : {}) }));
  const screenshot = row.screenshot_path ? await signedScreenshot(str(row.screenshot_path)) : undefined;
  return {
    id, url: str(row.url), finalUrl: str(row.final_url), auditedAt: str(row.audited_at), source: row.source === "lighthouse" ? "lighthouse" : "quick",
    ...(row.notice ? { notice: str(row.notice) } : {}), ...(row.prepared_for ? { preparedFor: str(row.prepared_for) } : {}),
    overall: num(row.overall), scores, findings, strengths: Array.isArray(row.strengths) ? (row.strengths as unknown[]).map(str) : [],
    metrics: Array.isArray(row.metrics) && row.metrics.length ? (row.metrics as AuditResult["metrics"]) : undefined,
    ...(screenshot ? { screenshot } : {}), ...(row.brand_review ? { brandReview: row.brand_review as AuditResult["brandReview"] } : {}),
    passed: num(row.passed), total: num(row.total), responseMs: num(row.response_ms), htmlBytes: num(row.html_bytes),
  };
}

export async function deleteAudit(id: string): Promise<void> {
  if (!isUuid(id)) throw new DbError(404, "Audit not found");
  const row = (await db.select("website_audits", { id: eq(id), select: "id,screenshot_path,final_url", limit: "1" }))[0];
  if (!row) throw new DbError(404, "Audit not found");
  await db.remove("website_audits", { id: eq(id) });
  if (row.screenshot_path) await removeScreenshot(str(row.screenshot_path));
  await addAudit({ area: "Website Audit", action: `Deleted the audit of ${hostOf(str(row.final_url))}` }).catch(() => undefined);
}
