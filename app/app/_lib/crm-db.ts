/**
 * Minimal server-side client for the Supabase `crm` schema (PostgREST over fetch).
 * Server only: it uses the service-role key, which must never reach the browser.
 * The routes that import this sit behind the password gate in proxy.ts.
 */

export class NotConfiguredError extends Error {
  constructor() { super("The CRM backend is not configured."); }
}
export class DbError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type Row = Record<string, unknown>;

// Also accepts the NEXT_-prefixed names, in case that is how the hosting environment was set up.
const envUrl = () => process.env.SUPABASE_URL ?? process.env.NEXT_SUPABASE_URL ?? "";
const envKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_SUPABASE_SERVICE_ROLE_KEY ?? "";

function config() {
  const url = envUrl().replace(/\/+$/, "");
  const key = envKey();
  if (!url || !key) throw new NotConfiguredError();
  return { url, key };
}
/** Connection details for the Storage API, which lives beside PostgREST on the same project. */
export const connection = config;
export const isConfigured = () => Boolean(envUrl() && envKey());

type Options = { method?: "GET" | "POST" | "PATCH" | "DELETE"; query?: Record<string, string>; body?: unknown; prefer?: string };

async function call(table: string, { method = "GET", query = {}, body, prefer }: Options): Promise<unknown> {
  const { url, key } = config();
  const qs = new URLSearchParams(query).toString();
  const response = await fetch(`${url}/rest/v1/${table}${qs ? `?${qs}` : ""}`, {
    method, cache: "no-store", signal: AbortSignal.timeout(15_000),
    headers: {
      apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json",
      "Accept-Profile": "crm", "Content-Profile": "crm", ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = text; try { message = (JSON.parse(text) as { message?: string }).message ?? text; } catch { /* keep raw text */ }
    throw new DbError(response.status, message.slice(0, 300));
  }
  return text ? JSON.parse(text) : [];
}

/** `eq.` filter value that is safe to put in a query string. */
export const eq = (value: string) => `eq.${value}`;

export const db = {
  select: (table: string, query: Record<string, string> = {}) => call(table, { query: { select: "*", ...query } }) as Promise<Row[]>,
  /** Insert, or update when the primary key / `onConflict` column already exists. Returns the saved rows. */
  upsert: (table: string, rows: Row | Row[], onConflict = "id") =>
    call(table, { method: "POST", query: { on_conflict: onConflict }, body: rows, prefer: "resolution=merge-duplicates,return=representation" }) as Promise<Row[]>,
  insert: (table: string, rows: Row | Row[]) => call(table, { method: "POST", body: rows, prefer: "return=representation" }) as Promise<Row[]>,
  update: (table: string, filter: Record<string, string>, patch: Row) => call(table, { method: "PATCH", query: filter, body: patch, prefer: "return=representation" }) as Promise<Row[]>,
  remove: (table: string, filter: Record<string, string>) => call(table, { method: "DELETE", query: filter, prefer: "return=minimal" }) as Promise<unknown>,
};
