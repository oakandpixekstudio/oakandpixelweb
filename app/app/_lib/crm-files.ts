import { z } from "zod";
import { DbError, connection, db, eq } from "./crm-db";
import { isUuid } from "./crm-map";
import { logActivity } from "./crm-related";
import { actingMember } from "./crm-settings";

/**
 * Files attached to clients, projects and tasks, kept in the private `crm-files` Storage bucket.
 * The browser sends the bytes straight to Storage with a one-time signed URL (so big files never pass
 * through this server), then tells us it is done; only then does the file get a row and appear in lists.
 * Downloads use a short-lived signed link. Nothing in the bucket is ever public.
 */

type Row = Record<string, unknown>;
const BUCKET = "crm-files";
export const MAX_BYTES = 25 * 1024 * 1024; // matches the bucket's own limit
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const fail = (status: number, message: string): never => { throw new DbError(status, message); };

export const FILE_SCOPES = ["client", "project", "task"] as const;
export type FileScope = (typeof FILE_SCOPES)[number];
export const isFileScope = (v: string): v is FileScope => (FILE_SCOPES as readonly string[]).includes(v);
const COLUMN: Record<FileScope, string> = { client: "client_id", project: "project_id", task: "task_id" };
const TABLE: Record<FileScope, string> = { client: "clients", project: "projects", task: "tasks" };

export type CrmFile = { id: string; name: string; type: string; size: number; at: string; by: string };

export const startSchema = z.object({
  name: z.string().trim().min(1, "Choose a file.").max(200),
  type: z.string().max(120).default(""),
  size: z.number().int().positive("That file is empty.").max(MAX_BYTES, "Files can be up to 25 MB."),
});
export const confirmSchema = z.object({ fileId: z.string().uuid(), name: z.string().trim().min(1).max(200), type: z.string().max(120).default("") });

/** Storage keys are picky; keep letters, digits and a few separators, and keep the extension. */
export const safeName = (name: string) => {
  const cleaned = name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").trim().replace(/\s+/g, "_").replace(/^\.+/, "").slice(-100);
  return cleaned || "file";
};
export const pathFor = (scope: FileScope, ownerId: string, fileId: string, name: string) => `${scope}/${ownerId}/${fileId}-${safeName(name)}`;

async function storage(method: "GET" | "POST" | "PUT" | "DELETE", route: string, body?: unknown): Promise<Response> {
  const { url, key } = connection();
  return fetch(`${url}/storage/v1/${route}`, {
    method, cache: "no-store", signal: AbortSignal.timeout(20_000),
    headers: { apikey: key, Authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

async function requireOwner(scope: FileScope, id: string) {
  if (!isUuid(id)) fail(404, `${scope} not found`);
  const row = (await db.select(TABLE[scope], { id: eq(id), select: "id", limit: "1" }))[0];
  if (!row) fail(404, `${scope} not found`);
}

export async function listFiles(scope: FileScope, id: string): Promise<CrmFile[]> {
  await requireOwner(scope, id);
  const people = new Map((await db.select("members", { select: "id,full_name" })).map(m => [str(m.id), str(m.full_name)]));
  return (await db.select("files", { [COLUMN[scope]]: eq(id), order: "created_at.desc" })).map(r => ({
    id: str(r.id), name: str(r.file_name), type: str(r.mime_type), size: Number(r.size_bytes) || 0, at: str(r.created_at), by: people.get(str(r.uploaded_by)) || "Oak & Pixel Admin",
  }));
}

/** Step 1: reserve a place in the bucket and hand back a one-time upload address. */
export async function startUpload(scope: FileScope, id: string, input: z.infer<typeof startSchema>) {
  await requireOwner(scope, id);
  const fileId = crypto.randomUUID();
  const response = await storage("POST", `object/upload/sign/${BUCKET}/${encodePath(pathFor(scope, id, fileId, input.name))}`, {});
  if (!response.ok) fail(502, "Could not prepare the upload.");
  const { url } = (await response.json()) as { url?: string };
  if (!url) return fail(502, "Could not prepare the upload.");
  return { fileId, uploadUrl: `${connection().url}/storage/v1${url}` };
}

/** Step 2: the browser says the bytes are up. Check they really are, then record the file. */
export async function confirmUpload(scope: FileScope, id: string, input: z.infer<typeof confirmSchema>): Promise<CrmFile[]> {
  await requireOwner(scope, id);
  const path = pathFor(scope, id, input.fileId, input.name);
  const info = await storage("GET", `object/info/${BUCKET}/${encodePath(path)}`);
  if (!info.ok) fail(422, "The upload did not finish. Try again.");
  const meta = (await info.json()) as { size?: number };
  const size = Number(meta.size) || 0;
  if (size <= 0 || size > MAX_BYTES) { await storage("DELETE", `object/${BUCKET}/${encodePath(path)}`); fail(422, "Files can be up to 25 MB."); }
  const exists = (await db.select("files", { storage_bucket: eq(BUCKET), storage_path: eq(path), select: "id", limit: "1" }))[0];
  if (!exists) {
    await db.insert("files", { id: input.fileId, [COLUMN[scope]]: id, file_name: input.name, mime_type: input.type || null, size_bytes: size, storage_bucket: BUCKET, storage_path: path, scan_state: "skipped", uploaded_by: (await actingMember())?.id ?? null });
    await logActivity(scope, id, "file_added", `File added: ${input.name}`);
  }
  return listFiles(scope, id);
}

async function fileRow(fileId: string): Promise<Row> {
  if (!isUuid(fileId)) fail(404, "File not found");
  const row = (await db.select("files", { id: eq(fileId), limit: "1" }))[0];
  if (!row) fail(404, "File not found");
  return row as Row;
}

/** A link that works for one minute and downloads the file under its real name. */
export async function downloadLink(fileId: string): Promise<{ url: string }> {
  const row = await fileRow(fileId);
  const response = await storage("POST", `object/sign/${row.storage_bucket}/${encodePath(str(row.storage_path))}`, { expiresIn: 60 });
  if (!response.ok) fail(404, "That file is missing from storage.");
  const { signedURL } = (await response.json()) as { signedURL?: string };
  if (!signedURL) return fail(502, "Could not prepare the download.");
  return { url: `${connection().url}/storage/v1${signedURL}${signedURL.includes("?") ? "&" : "?"}download=${encodeURIComponent(str(row.file_name))}` };
}

export async function deleteFile(fileId: string): Promise<void> {
  const row = await fileRow(fileId);
  const gone = await storage("DELETE", `object/${row.storage_bucket}/${encodePath(str(row.storage_path))}`);
  if (!gone.ok && gone.status !== 404) fail(502, "Could not remove the file from storage.");
  await db.remove("files", { id: eq(fileId) });
  const scope = FILE_SCOPES.find(s => row[COLUMN[s]]);
  if (scope) await logActivity(scope, row[COLUMN[scope]], "file_removed", `File removed: ${str(row.file_name)}`);
}

