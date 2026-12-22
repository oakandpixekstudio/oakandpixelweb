"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Settings state for the Settings tabs.
 *
 * With the backend configured (see DemoDataProvider), each key is loaded from the database and saved back
 * through /api/crm/settings/[key]. Otherwise settings stay in this browser (localStorage), as before.
 * The hooks keep the same shape either way, so the panels do not know which one they are using.
 */
const PREFIX = "oak-pixel-settings:";

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try { const raw = localStorage.getItem(PREFIX + key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* storage full or blocked: the change lasts for this visit only */ }
}

export type AuditEntry = { id: string; time: string; actor: string; area: string; action: string };

// ---- backend connection -----------------------------------------------------------------------

type Kind = "single" | "list" | "map";
const KINDS: Record<string, Kind> = {
  project: "single", invoicing: "single", email: "single", notifications: "single", organisation: "single",
  automation: "list", services: "list", stages: "list", members: "list", roles: "list", integrations: "map",
};
type Backend = { values: Record<string, unknown>; audit: AuditEntry[] };
type Item = { id: string };

let backend: Backend | null = null;
const latest: Record<string, unknown> = {};      // what the screen holds right now, per key
const pending: Record<string, boolean> = {};     // a save for this key is queued but has not started
const listeners = new Map<string, Set<(value: unknown) => void>>();
const errorListeners = new Set<() => void>();
const savedListeners = new Set<(key: string) => void>();
let queue: Promise<unknown> = Promise.resolve();

/** Called by the data provider once the first load has finished. Pass null to use browser storage. */
export function registerSettingsBackend(next: Backend | null) { backend = next; for (const k of Object.keys(latest)) delete latest[k]; }
/** Subscribe to "a setting was saved on the server". */
export function onSettingSaved(fn: (key: string) => void) { savedListeners.add(fn); return () => { savedListeners.delete(fn); }; }
/** Subscribe to "a save failed and was undone". Returns the unsubscribe function. */
export function onSettingsSaveError(fn: () => void) { errorListeners.add(fn); return () => { errorListeners.delete(fn); }; }

const live = (key: string) => backend !== null && key in KINDS;
const emit = (key: string, value: unknown) => listeners.get(key)?.forEach(fn => fn(value));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What changed between the stored value and the screen's value, in the shape the server expects. */
export function payloadFor(key: string, stored: unknown, next: unknown): { body: unknown; empty: boolean } {
  const kind = KINDS[key];
  if (kind === "single") return { body: { value: next }, empty: false };
  if (kind === "map") {
    const before = (stored ?? {}) as Record<string, string>, after = (next ?? {}) as Record<string, string>;
    const upsert = Object.fromEntries(Object.entries(after).filter(([k, v]) => before[k] !== v));
    const remove = Object.keys(before).filter(k => !(k in after));
    return { body: { upsert, remove }, empty: !Object.keys(upsert).length && !remove.length };
  }
  const before = (Array.isArray(stored) ? stored : []) as Item[], after = (Array.isArray(next) ? next : []) as Item[];
  const byId = new Map(before.map(i => [i.id, i]));
  const kept = new Set(after.map(i => i.id));
  const upsert = after.filter(i => !same(byId.get(i.id), i));
  const remove = before.filter(i => !kept.has(i.id)).map(i => i.id);
  const order = after.map(i => i.id);
  return { body: { upsert, remove, order }, empty: !upsert.length && !remove.length && same(order, before.map(i => i.id)) };
}

/** Swap the browser's temporary ids for the ones the database assigned. */
export function remap(key: string, value: unknown, ids: Record<string, string>): unknown {
  if (!Object.keys(ids).length || !Array.isArray(value)) return value;
  return (value as Item[]).map(i => (ids[i.id] ? { ...i, id: ids[i.id] } : i));
}

function schedule(key: string, value: unknown) {
  latest[key] = value;
  if (pending[key]) return;               // a queued save will pick up the newest value when it runs
  pending[key] = true;
  queue = queue.then(async () => {
    pending[key] = false;
    const sent = latest[key], stored = backend?.values[key];
    const { body, empty } = payloadFor(key, stored, sent);
    if (empty) return;
    try {
      const response = await fetch(`/api/crm/settings/${encodeURIComponent(key)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
      const { value: canonical, ids } = (await response.json()) as { value: unknown; ids?: Record<string, string> };
      if (backend) backend.values[key] = canonical;
      if (pending[key]) { latest[key] = remap(key, latest[key], ids ?? {}); emit(key, latest[key]); } // newer edits are waiting: keep them, with real ids
      else { latest[key] = canonical; emit(key, canonical); }
      savedListeners.forEach(fn => fn(key));
    } catch (error) {
      console.error(`[settings] "${key}" could not be saved; restoring the saved copy.`, error);
      latest[key] = stored; emit(key, stored); errorListeners.forEach(fn => fn());
    }
  });
}

// ---- hooks ------------------------------------------------------------------------------------

export function usePersisted<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (live(key) ? (key in backend!.values ? (backend!.values[key] as T) : initial) : read(key, initial)));
  const ref = useRef(value);
  useEffect(() => {
    const set = listeners.get(key) ?? new Set();
    const fn = (next: unknown) => { ref.current = next as T; setValue(next as T); };
    set.add(fn); listeners.set(key, set);
    return () => { set.delete(fn); };
  }, [key]);
  const set = useCallback((next: T | ((current: T) => T)) => {
    const resolved = typeof next === "function" ? (next as (current: T) => T)(ref.current) : next;
    ref.current = resolved; setValue(resolved);
    if (live(key)) schedule(key, resolved); else write(key, resolved);
  }, [key]);
  return [value, set] as const;
}

/** A form with explicit Save and Discard: edits stay in a draft until saved. */
export function useDraft<T extends object>(key: string, defaults: T) {
  const [saved, setSaved] = usePersisted<T>(key, defaults);
  const merged = { ...defaults, ...saved };
  const [draft, setDraft] = useState<T>(merged);
  return {
    draft,
    set: (patch: Partial<T>) => setDraft(current => ({ ...current, ...patch })),
    save: () => setSaved(draft),
    discard: () => setDraft(merged),
    dirty: JSON.stringify(draft) !== JSON.stringify(merged),
  };
}

// ---- audit log --------------------------------------------------------------------------------

const SEED_AUDIT: AuditEntry[] = [
  { id: "seed-8", time: "2026-11-17T14:21:00.000Z", actor: "Oak & Pixel Admin", area: "Emails", action: "Sent email “Website content for review” to Trellis Capital" },
  { id: "seed-7", time: "2026-11-17T11:05:00.000Z", actor: "Lerato Maseko", area: "Projects", action: "Moved “Corporate Website Redesign” to In Progress" },
  { id: "seed-6", time: "2026-11-16T16:40:00.000Z", actor: "Oak & Pixel Admin", area: "Invoices", action: "Marked invoice INV-0041 as Paid" },
  { id: "seed-5", time: "2026-11-16T09:12:00.000Z", actor: "Thandi Moyo", area: "Clients", action: "Added contact Naledi Bhengu to Mavena Studio" },
  { id: "seed-4", time: "2026-11-13T13:30:00.000Z", actor: "Oak & Pixel Admin", area: "Pipeline", action: "Moved “Rivermere Marketing Site” to Negotiation" },
  { id: "seed-3", time: "2026-11-12T10:02:00.000Z", actor: "Sizwe Dlamini", area: "Tasks", action: "Completed task “Homepage wireframes”" },
  { id: "seed-2", time: "2026-11-10T08:45:00.000Z", actor: "Oak & Pixel Admin", area: "Settings", action: "Updated organisation profile" },
  { id: "seed-1", time: "2026-11-03T07:30:00.000Z", actor: "Oak & Pixel Admin", area: "People & Access", action: "Created the workspace" },
];

/** Record a settings change in the audit log. */
export function logAudit(area: string, action: string) {
  const entry: AuditEntry = { id: `a${Date.now()}${Math.random().toString(36).slice(2, 6)}`, time: new Date().toISOString(), actor: "Oak & Pixel Admin", area, action };
  if (backend) {
    backend.audit = [entry, ...backend.audit].slice(0, 500);
    queue = queue.then(() => fetch("/api/crm/audit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ area, action }) }).then(r => { if (!r.ok) throw new Error(String(r.status)); }).catch(error => console.error("[settings] audit entry not saved", error)));
    return;
  }
  write("audit", [entry, ...read<AuditEntry[]>("audit", SEED_AUDIT)].slice(0, 500));
}

export const readAudit = () => (backend ? backend.audit : read<AuditEntry[]>("audit", SEED_AUDIT));
