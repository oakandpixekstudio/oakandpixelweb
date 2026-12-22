import { DbError, connection, db, eq } from "./crm-db";
import { isUuid } from "./crm-map";

/** Serves a file that came in with an email (a picture in the body, or an attachment) from private storage. */

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const SAFE_INLINE = /^image\/(png|jpe?g|gif|webp)$/i; // never SVG, which can carry script

export type Asset = { body: ReadableStream<Uint8Array> | null; type: string; inline: boolean; name: string };

export async function loadAsset(id: string): Promise<Asset> {
  if (!isUuid(id)) throw new DbError(404, "file not found");
  const row = (await db.select("email_attachments", { id: eq(id), select: "file_name,mime_type,storage_path", limit: "1" }))[0];
  if (!row || !row.storage_path) throw new DbError(404, "file not found");
  const { url, key } = connection();
  const path = str(row.storage_path).split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${url}/storage/v1/object/crm-files/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new DbError(404, "file not found");
  const type = str(row.mime_type);
  return { body: response.body, type: SAFE_INLINE.test(type) ? type : "application/octet-stream", inline: SAFE_INLINE.test(type), name: str(row.file_name) || "file" };
}

const objectUrl = (path: string) => `${connection().url}/storage/v1/object/crm-files/${path.split("/").map(encodeURIComponent).join("/")}`;
const authHeaders = () => { const { key } = connection(); return { apikey: key, Authorization: `Bearer ${key}` }; };

/** Save bytes in the private bucket. */
export async function putObject(path: string, bytes: Buffer, type: string): Promise<void> {
  const response = await fetch(objectUrl(path), { method: "POST", headers: { ...authHeaders(), "Content-Type": type || "application/octet-stream", "x-upsert": "false" }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new DbError(502, `Could not store the file (${response.status}).`);
}
export async function getObject(path: string): Promise<Buffer> {
  const response = await fetch(objectUrl(path), { headers: authHeaders(), cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new DbError(404, "file not found");
  return Buffer.from(await response.arrayBuffer());
}
export async function removeObject(path: string): Promise<void> {
  const response = await fetch(objectUrl(path), { method: "DELETE", headers: authHeaders(), signal: AbortSignal.timeout(20_000) });
  if (!response.ok && response.status !== 404) console.error("[crm] could not remove stored file", path, response.status);
}
