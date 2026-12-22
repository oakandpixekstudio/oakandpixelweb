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
