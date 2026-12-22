"use client";

import { withProgress, withTaskProgress } from "@/_lib/progress";
import { withClientFigures } from "@/_lib/client-figures";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import * as seed from "@/_mocks/data";
import { onSettingSaved, onSettingsSaveError, registerSettingsBackend } from "@/_lib/settings-store";
import type { AuditEntry } from "@/_lib/settings-store";
import type { AppNotification, AppSignature, Client, EmailMessage, Invoice, Opportunity, OpportunityStage, Project, ProjectStage, Task, Template } from "@/_types";

type DemoState = {
  clients: Client[]; projects: Project[]; opportunities: Opportunity[]; tasks: Task[];
  emails: EmailMessage[]; templates: Template[]; invoices: Invoice[]; notifications: AppNotification[]; signature: AppSignature;
};
type DemoContextValue = DemoState & {
  moveProject: (id: string, stage: ProjectStage) => void;
  moveOpportunity: (id: string, stage: OpportunityStage) => void;
  /** A pipeline stage was renamed in Settings: keep the deals in it. (With a backend, the database does this and the deals are reloaded.) */
  renameOpportunityStage: (from: string, to: string) => void;
  updateTask: (id: string, patch: Partial<Task>) => void;
  addClient: (client: Client) => void;
  addTask: (task: Task) => void;
  addEmail: (email: EmailMessage) => void;
  updateTemplate: (id: string, body: string) => void;
  upsertClient: (client: Client) => void;
  deleteClient: (id: string) => void;
  upsertProject: (project: Project) => void;
  deleteProject: (id: string) => void;
  upsertTask: (task: Task) => void;
  deleteTask: (id: string) => void;
  upsertOpportunity: (opportunity: Opportunity) => void;
  deleteOpportunity: (id: string) => void;
  upsertInvoice: (invoice: Invoice) => void;
  deleteInvoice: (id: string) => void;
  upsertTemplate: (template: Template) => void;
  deleteTemplate: (id: string) => void;
  updateEmail: (id: string, patch: Partial<EmailMessage>) => void;
  deleteEmail: (id: string) => void;
  setSignature: (signature: AppSignature) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  reset: () => void;
  /** True when the data comes from the backend. Screens use it to drop notes that only fit the sample-data demo. */
  live: boolean;
};

/**
 * Where the data comes from:
 *  - "live": the Supabase backend, through the /api/crm routes (when the server has its keys).
 *  - "demo": the sample data kept in this browser (when the backend is not configured), as before.
 * Pages see the same interface either way. In live mode every change updates the screen at once
 * and is saved in the background, in order; if a save fails the screen is reloaded from the server.
 */
type Mode = "pending" | "live" | "demo" | "failed";

const initialState: DemoState = { clients: seed.clients, projects: seed.projects, opportunities: seed.opportunities, tasks: seed.tasks, emails: seed.emails, templates: seed.templates, invoices: seed.invoices, notifications: seed.notifications, signature: seed.signature };
const emptyState: DemoState = { clients: [], projects: [], opportunities: [], tasks: [], emails: [], templates: [], invoices: [], notifications: [], signature: seed.signature };
const upsert = <T extends { id: string }>(rows: T[], row: T) => rows.some(r => r.id === row.id) ? rows.map(r => r.id === row.id ? row : r) : [row, ...rows];
const DemoContext = createContext<DemoContextValue | null>(null);
const STORAGE_KEY = "oak-pixel-workspace-demo-v2";
const SIGN_IN = "/sign-in";
const NOTIFYING = /^\/api\/crm\/(clients|projects|opportunities|invoices|emails)(\/|$)/;

type ServerState = Omit<DemoState, "signature"> & { signature: AppSignature | null; settings: Record<string, unknown>; audit: AuditEntry[] };
type Loaded = { data: DemoState; settings: Record<string, unknown>; audit: AuditEntry[] };
type Entity = "clients" | "projects" | "opportunities" | "tasks" | "emails" | "templates" | "invoices";

export function DemoDataProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<DemoState>(emptyState);
  const [mode, setMode] = useState<Mode>("pending");
  const [hydrated, setHydrated] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const live = mode === "live";

  const fetchState = useCallback(async (): Promise<({ status: "ok" } & Loaded) | { status: "unconfigured" | "signed-out" | "failed" }> => {
    try {
      const response = await fetch("/api/crm/state", { cache: "no-store" });
      if (response.status === 503) return { status: "unconfigured" };
      if (response.status === 401) return { status: "signed-out" };
      if (!response.ok) return { status: "failed" };
      const { settings, audit, ...data } = (await response.json()) as ServerState;
      return { status: "ok", data: { ...data, signature: data.signature ?? seed.signature }, settings: settings ?? {}, audit: audit ?? [] };
    } catch { return { status: "failed" }; }
  }, []);

  const startDemo = useCallback(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        // Fill any fields added since the state was saved (e.g. dates) from the seed data.
        const parsed = JSON.parse(saved) as DemoState;
        const fill = <T extends { id: string }>(rows: T[], base: T[]) => rows.map(row => ({ ...base.find(b => b.id === row.id), ...row }));
        setState({ ...parsed, notifications: parsed.notifications ?? seed.notifications, signature: parsed.signature ?? seed.signature, clients: fill(parsed.clients, seed.clients), projects: fill(parsed.projects, seed.projects) });
      } else setState(initialState);
    } catch { setState(initialState); }
    registerSettingsBackend(null);
    setHydrated(true);
    setMode("demo");
  }, []);

  // Load once the visitor is past the sign-in screen (the data routes need the session cookie).
  useEffect(() => {
    if (mode === "live" || mode === "demo" || pathname === SIGN_IN) return;
    let cancelled = false;
    void fetchState().then(result => {
      if (cancelled) return;
      if (result.status === "ok") { registerSettingsBackend({ values: result.settings, audit: result.audit }); setState(result.data); setMode("live"); }
      else if (result.status === "unconfigured") startDemo();
      else if (result.status === "failed") setMode("failed");
    });
    return () => { cancelled = true; };
  }, [pathname, mode, fetchState, startDemo]);

  useEffect(() => onSettingsSaveError(() => setSaveError(true)), []);
  // Renaming or removing a pipeline stage changes deals in the database; pick the changes up.
  useEffect(() => onSettingSaved(key => {
    if (key !== "stages") return;
    void fetchState().then(result => { if (result.status === "ok") setState(s => ({ ...s, opportunities: result.data.opportunities })); });
  }), [fetchState]);
  useEffect(() => { if (!saveError) return; const timer = setTimeout(() => setSaveError(false), 6000); return () => clearTimeout(timer); }, [saveError]);
  useEffect(() => { if (mode === "demo" && hydrated) localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }, [state, mode, hydrated]);

  /** Save a change in the background, one request at a time so a create always lands before its later edits. */
  const save = useCallback((method: "PUT" | "PATCH" | "DELETE", url: string, body?: unknown) => {
    if (!live) return;
    queue.current = queue.current.then(async () => {
      try {
        const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
        if (!response.ok) throw new Error(`${method} ${url} failed (${response.status}): ${await response.text()}`);
        // The server may have raised a notification (a new client, an invoice paid, ...): refresh the bell.
        if (method !== "DELETE" && NOTIFYING.test(url)) {
          const list = await fetch("/api/crm/notifications", { cache: "no-store" }).then(r => (r.ok ? (r.json() as Promise<AppNotification[]>) : null)).catch(() => null);
          if (list) setState(s => ({ ...s, notifications: list }));
        }
      } catch (error) {
        console.error("[workspace] A change could not be saved; reloading from the server.", error);
        setSaveError(true);
        const result = await fetchState();
        if (result.status === "ok") setState(result.data);
      }
    });
  }, [live, fetchState]);

  const put = useCallback((entity: Entity, record: { id: string }) => save("PUT", `/api/crm/${entity}`, record), [save]);
  const patch = useCallback((entity: Entity, id: string, changes: object) => save("PATCH", `/api/crm/${entity}/${encodeURIComponent(id)}`, changes), [save]);
  const remove = useCallback((entity: Entity, id: string) => save("DELETE", `/api/crm/${entity}/${encodeURIComponent(id)}`), [save]);

  const value = useMemo<DemoContextValue>(() => ({
    ...state,
    tasks: withTaskProgress(state.tasks),
    projects: withProgress(state.projects, state.tasks),
    clients: withClientFigures(state.clients, state.opportunities, state.invoices),
    live,
    moveProject: (id, stage) => { setState(s => ({ ...s, projects: s.projects.map(p => p.id === id ? { ...p, stage } : p) })); patch("projects", id, { stage }); },
    moveOpportunity: (id, stage) => { setState(s => ({ ...s, opportunities: s.opportunities.map(o => o.id === id ? { ...o, stage } : o) })); patch("opportunities", id, { stage }); },
    updateTask: (id, changes) => { const { id: _ignored, ...fields } = changes; void _ignored; setState(s => ({ ...s, tasks: s.tasks.map(t => t.id === id ? { ...t, ...changes } : t) })); patch("tasks", id, fields); },
    addClient: client => { setState(s => ({ ...s, clients: [client, ...s.clients] })); put("clients", client); },
    addTask: task => { setState(s => ({ ...s, tasks: [task, ...s.tasks] })); put("tasks", task); },
    addEmail: email => { setState(s => ({ ...s, emails: [email, ...s.emails] })); put("emails", email); },
    updateTemplate: (id, body) => { setState(s => ({ ...s, templates: s.templates.map(t => t.id === id ? { ...t, body, updated: "Just now" } : t) })); patch("templates", id, { body }); },
    upsertClient: client => { setState(s => ({ ...s, clients: upsert(s.clients, client) })); put("clients", client); },
    deleteClient: id => {
      setState(s => {
        const projectIds = s.projects.filter(p => p.clientId === id).map(p => p.id);
        return { ...s, clients: s.clients.filter(c => c.id !== id), projects: s.projects.filter(p => p.clientId !== id), tasks: s.tasks.filter(t => !projectIds.includes(t.projectId)),
          opportunities: s.opportunities.filter(o => o.clientId !== id), invoices: s.invoices.filter(i => i.clientId !== id), emails: s.emails.filter(e => e.clientId !== id) };
      });
      remove("clients", id);
    },
    upsertProject: project => { setState(s => ({ ...s, projects: upsert(s.projects, project) })); put("projects", project); },
    deleteProject: id => { setState(s => ({ ...s, projects: s.projects.filter(p => p.id !== id), tasks: s.tasks.filter(t => t.projectId !== id),
      invoices: s.invoices.map(i => i.projectId === id ? { ...i, projectId: undefined } : i), emails: s.emails.map(e => e.projectId === id ? { ...e, projectId: undefined } : e) })); remove("projects", id); },
    upsertTask: task => { setState(s => ({ ...s, tasks: upsert(s.tasks, task) })); put("tasks", task); },
    deleteTask: id => { setState(s => ({ ...s, tasks: s.tasks.filter(t => t.id !== id) })); remove("tasks", id); },
    upsertOpportunity: opportunity => { setState(s => ({ ...s, opportunities: upsert(s.opportunities, opportunity) })); put("opportunities", opportunity); },
    deleteOpportunity: id => { setState(s => ({ ...s, opportunities: s.opportunities.filter(o => o.id !== id) })); remove("opportunities", id); },
    upsertInvoice: invoice => { setState(s => ({ ...s, invoices: upsert(s.invoices, invoice) })); put("invoices", invoice); },
    deleteInvoice: id => { setState(s => ({ ...s, invoices: s.invoices.filter(i => i.id !== id) })); remove("invoices", id); },
    upsertTemplate: template => { setState(s => ({ ...s, templates: upsert(s.templates, template) })); put("templates", template); },
    deleteTemplate: id => { setState(s => ({ ...s, templates: s.templates.filter(t => t.id !== id) })); remove("templates", id); },
    updateEmail: (id, changes) => { const { id: _ignored, ...fields } = changes; void _ignored; setState(s => ({ ...s, emails: s.emails.map(e => e.id === id ? { ...e, ...changes } : e) })); patch("emails", id, fields); },
    deleteEmail: id => { setState(s => ({ ...s, emails: s.emails.filter(e => e.id !== id) })); remove("emails", id); },
    renameOpportunityStage: (from, to) => { if (!live) setState(s => ({ ...s, opportunities: s.opportunities.map(o => o.stage === from ? { ...o, stage: to } : o) })); },
    setSignature: signature => { setState(s => ({ ...s, signature })); save("PUT", "/api/crm/signature", signature); },
    markNotificationRead: id => { setState(s => ({ ...s, notifications: s.notifications.map(n => n.id === id ? { ...n, read: true } : n) })); save("PATCH", `/api/crm/notifications/${encodeURIComponent(id)}`); },
    markAllNotificationsRead: () => { setState(s => ({ ...s, notifications: s.notifications.map(n => ({ ...n, read: true })) })); save("PATCH", "/api/crm/notifications/all"); },
    // Demo mode restores the sample data. Live mode never wipes the backend: it just reloads what is saved.
    reset: () => {
      if (live) { void fetchState().then(result => { if (result.status === "ok") { registerSettingsBackend({ values: result.settings, audit: result.audit }); setState(result.data); } }); return; }
      localStorage.removeItem(STORAGE_KEY); setState(initialState);
    },
  }), [state, live, put, patch, remove, save, fetchState]);

  if (mode === "failed") {
    return <div role="alert" style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: 24, textAlign: "center" }}>
      <div><p>The workspace could not load its data.</p><p><button type="button" onClick={() => setMode("pending")}>Try again</button></p></div>
    </div>;
  }
  // Wait for the first load so no page flashes an empty state. The sign-in screen needs no data.
  if (mode === "pending" && pathname !== SIGN_IN) return null;
  return <DemoContext.Provider value={value}>{children}
    {saveError && <div role="alert" style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 1000, padding: "10px 16px", borderRadius: 10, background: "var(--panel, #0f1b1d)", border: "1px solid var(--line, #243234)", color: "var(--text, inherit)", fontSize: 13, boxShadow: "0 8px 30px rgba(0,0,0,.35)" }}>A change could not be saved, so it was undone. Please try again.</div>}
  </DemoContext.Provider>;
}

export function useDemoData() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("useDemoData must be used inside DemoDataProvider");
  return context;
}
