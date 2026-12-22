"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, FileText, Plus, Trash2, Upload } from "lucide-react";
import { Panel } from "@/_components/shared";
import { RowMenu } from "@/_components/row-menu";
import { RecordForm, type FieldDef, type FormValues } from "@/_components/record-form";
import { useDialogs } from "@/_components/dialogs";
import { useDemoData } from "@/_providers/demo-data-provider";
import { money } from "@/_lib/invoice-math";

/**
 * The tabs that hang off a record (notes, subtasks, comments, payments, activity). Each loads its own list
 * from the server when it opens, so the first load of the workspace stays small. In sample-data mode there is
 * no server to ask, so they say so instead.
 */

type Note = { id: string; body: string; author: string; at: string; edited: boolean };
type Subtask = { id: string; label: string; done: boolean };
type Comment = { id: string; body: string; author: string; at: string };
type Payment = { id: string; amount: number; method: string; reference: string; at: string; voided: boolean };
type CrmFile = { id: string; name: string; type: string; size: number; at: string; by: string };
type ActivityItem = { id: string; title: string; detail: string; at: string };

/** "22 Dec 2026, 15:05" in Johannesburg time. */
export function formatWhen(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Johannesburg", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}

/** A list from the server, plus a way to change it. Every change returns the new list. */
function useList<T>(path: string) {
  const { live } = useDemoData();
  const { toast } = useDialogs();
  const [items, setItems] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    fetch(path, { cache: "no-store" }).then(r => (r.ok ? r.json() : Promise.reject())).then((list: T[]) => { if (!cancelled) setItems(list); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [live, path]);
  const change = useCallback(async (method: "POST" | "PATCH" | "DELETE", url: string, body?: unknown): Promise<boolean> => {
    try {
      const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const b = await r.json().catch(() => null);
      if (!r.ok) { toast(b?.error ?? "That could not be saved.", "error"); return false; }
      if (Array.isArray(b)) setItems(b as T[]);
      return true;
    } catch { toast("That could not be saved.", "error"); return false; }
  }, [toast]);
  return { live, items, setItems, failed, change };
}

const Empty = ({ children }: { children: React.ReactNode }) => <div className="empty" style={{ minHeight: 90 }}>{children}</div>;
const Loading = ({ failed }: { failed: boolean }) => <Empty>{failed ? "Could not load this. Reload the page to try again." : "Loading…"}</Empty>;
const Unavailable = ({ what }: { what: string }) => <Empty>{what} are not available yet.</Empty>;


function Composer({ placeholder, label, onSubmit, rows = 3 }: { placeholder: string; label: string; onSubmit: (text: string) => Promise<boolean>; rows?: number }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => { if (!text.trim() || busy) return; setBusy(true); const ok = await onSubmit(text.trim()); setBusy(false); if (ok) setText(""); };
  return <div className="rt-compose">
    <textarea className="textarea" rows={rows} aria-label={placeholder} placeholder={placeholder} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submit(); }}/>
    <button type="button" className="button primary" disabled={!text.trim() || busy} onClick={() => void submit()}><Plus size={16}/>{label}</button>
    
  </div>;
}

export function NotesPanel({ scope, id }: { scope: "client" | "project" | "invoice"; id: string }) {
  const { confirm } = useDialogs();
  const base = `/api/crm/notes/${scope}/${encodeURIComponent(id)}`;
  const { live, items, setItems, failed, change } = useList<Note>(base);
  if (!live) return <Panel title="Notes"><Unavailable what="Notes"/></Panel>;
  return <Panel title="Notes">
    <Composer placeholder="Write a note…" label="Add note" onSubmit={text => change("POST", base, { body: text })}/>
    {!items ? <Loading failed={failed}/> : items.length === 0 ? <Empty>No notes yet.</Empty> : items.map(n => <div className="rt-row" key={n.id}>
      <i/><span className="rt-main"><b>{n.body}</b><small>{n.author}{n.edited ? " · edited" : ""}</small></span><time className="rt-time">{formatWhen(n.at)}</time>
      <button type="button" className="icon-button" aria-label="Delete note" onClick={async () => { if (await confirm({ title: "Delete this note?", message: "This cannot be undone.", confirmLabel: "Delete", tone: "danger" })) void change("DELETE", `/api/crm/note/${n.id}`).then(ok => ok && setItems(list => (list ?? []).filter(x => x.id !== n.id))); }}><Trash2 size={15}/></button>
    </div>)}
    
  </Panel>;

}

export function ActivityPanel({ scope, id }: { scope: "client" | "project" | "task" | "invoice"; id: string }) {
  const { live, items, failed } = useList<ActivityItem>(`/api/crm/activity/${scope}/${encodeURIComponent(id)}`);
  if (!live) return <Panel title="Activity"><Unavailable what="Activity"/></Panel>;
  return <Panel title="Activity">
    {!items ? <Loading failed={failed}/> : items.length === 0 ? <Empty>No activity recorded yet.</Empty> : items.map((a, i) => <div className="rt-row" key={a.id}>
      <i className={i === 0 ? "" : "muted"}/><span className="rt-main"><b>{a.title}</b>{a.detail && <small>{a.detail}</small>}</span><time className="rt-time">{formatWhen(a.at)}</time>
    </div>)}
    
  </Panel>;
}

export function SubtasksPanel({ taskId }: { taskId: string }) {
  const base = `/api/crm/task/${taskId}/subtasks`;
  const { live, items, failed, change } = useList<Subtask>(base);
  if (!live) return <Unavailable what="Subtasks"/>;
  const done = items?.filter(s => s.done).length ?? 0;
  return <div>
    <Composer placeholder="Add a subtask…" label="Add subtask" rows={1} onSubmit={label => change("POST", base, { label })}/>
    {!items ? <Loading failed={failed}/> : items.length === 0 ? <Empty>No subtasks yet.</Empty> : <>
      <p style={{ color: "var(--muted)", fontSize: 12, margin: "0 0 4px" }}>{done} of {items.length} done</p>
      {items.map(s => <div className="rt-row" key={s.id} style={{ alignItems: "center" }}>
        <label className="check-row" style={{ flex: 1, paddingTop: 0 }}><input type="checkbox" checked={s.done} onChange={e => void change("PATCH", `${base}/${s.id}`, { done: e.target.checked })}/><span style={s.done ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>{s.label}</span></label>
        <button type="button" className="icon-button" aria-label={`Delete ${s.label}`} onClick={() => void change("DELETE", `${base}/${s.id}`)}><Trash2 size={15}/></button>
      </div>)}
    </>}
    
  </div>;
}

export function CommentsPanel({ taskId }: { taskId: string }) {
  const { confirm } = useDialogs();
  const base = `/api/crm/task/${taskId}/comments`;
  const { live, items, failed, change } = useList<Comment>(base);
  if (!live) return <Unavailable what="Comments"/>;
  return <div>
    {!items ? <Loading failed={failed}/> : items.length === 0 ? <Empty>No comments yet.</Empty> : items.map(c => <div className="rt-row" key={c.id}>
      <i/><span className="rt-main"><b>{c.body}</b><small>{c.author}</small></span><time className="rt-time">{formatWhen(c.at)}</time>
      <button type="button" className="icon-button" aria-label="Delete comment" onClick={async () => { if (await confirm({ title: "Delete this comment?", message: "This cannot be undone.", confirmLabel: "Delete", tone: "danger" })) void change("DELETE", `${base}/${c.id}`); }}><Trash2 size={15}/></button>
    </div>)}
    <div style={{ marginTop: 12 }}><Composer placeholder="Write a comment…" label="Comment" onSubmit={body => change("POST", base, { body })}/></div>
    
  </div>;
}

/** The read-only list on the invoice Overview. */
export function PaymentHistory({ number }: { number: string }) {
  const { live, items, failed } = useList<Payment>(`/api/crm/invoice/${encodeURIComponent(number)}/payments`);
  if (!live) return <Unavailable what="Payments"/>;
  if (!items) return <Loading failed={failed}/>;
  const list = items.filter(p => !p.voided);
  return list.length === 0 ? <Empty>No payments recorded.</Empty> : <>{list.map(p => <div className="rt-row" key={p.id} style={{ alignItems: "center" }}>
    <CheckCircle2 size={20} color="var(--green)"/><span className="rt-main"><b>Payment Received</b><small>{formatWhen(p.at)} · {p.method}{p.reference ? ` · ${p.reference}` : ""}</small></span><strong>{money(p.amount)}</strong>
  </div>)}</>;
}

const paymentFields: FieldDef[] = [
  { name: "amount", label: "Amount (R)", type: "number", required: true, min: 0 },
  { name: "method", label: "Method", type: "select", options: ["EFT", "Card", "Cash", "Other"] },
  { name: "receivedAt", label: "Date received", type: "date" },
  { name: "reference", label: "Reference", wide: true, placeholder: "Optional" },
];

export function PaymentsPanel({ number, balance, status }: { number: string; balance: number; status: string }) {
  const { confirm, toast } = useDialogs();
  const { reset } = useDemoData();
  const base = `/api/crm/invoice/${encodeURIComponent(number)}/payments`;
  const { live, items, failed, change } = useList<Payment>(base);
  const [form, setForm] = useState(false);
  if (!live) return <Panel title="Payments"><Unavailable what="Payments"/></Panel>;
  const record = async (v: FormValues) => {
    setForm(false);
    const date = String(v.receivedAt ?? "");
    if (await change("POST", base, { amount: Number(v.amount), method: v.method, reference: String(v.reference ?? ""), ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? { receivedAt: date } : {}) })) { toast("Payment recorded"); reset(); }
  };
  return <Panel title="Payments" action={<button type="button" className="button" disabled={status === "Draft" || balance <= 0} onClick={() => setForm(true)} title={status === "Draft" ? "Send the invoice first" : balance <= 0 ? "Paid in full" : undefined}><Plus size={16}/>Record payment</button>}>
    {!items ? <Loading failed={failed}/> : items.length === 0 ? <Empty>No payments recorded.</Empty> : items.map(p => <div className="rt-row" key={p.id} style={{ alignItems: "center" }}>
      <CheckCircle2 size={20} color={p.voided ? "var(--muted)" : "var(--green)"}/>
      <span className={`rt-main ${p.voided ? "rt-void" : ""}`}><b>{money(p.amount)}</b><small>{p.method}{p.reference ? ` · ${p.reference}` : ""}{p.voided ? " · reversed" : ""}</small></span>
      <time className="rt-time">{formatWhen(p.at)}</time>
      {!p.voided && <RowMenu label="Payment actions" items={[{ label: "Reverse payment", icon: Trash2, tone: "danger", onClick: async () => { if (await confirm({ title: "Reverse this payment?", message: "It stays in the history, marked as reversed, and the invoice balance goes back up.", confirmLabel: "Reverse", tone: "danger" }) && await change("DELETE", `${base}/${p.id}`)) { toast("Payment reversed"); reset(); } } }]}/>}
    </div>)}
    {form && <RecordForm title={`Record payment for ${number}`} subtitle={`Balance due ${money(balance)}`} fields={paymentFields} initial={{ amount: Math.round(balance * 100) / 100 }} submitLabel="Record payment" onClose={() => setForm(false)} onSubmit={v => void record(v)}/>}
    
  </Panel>;
}

export const formatSize = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const MAX_FILE = 25 * 1024 * 1024;

/** Files for a client, project or task. Bytes go straight to Supabase Storage; this page only brokers the upload. */
export function FilesPanel({ scope, id, boxed = false }: { scope: "client" | "project" | "task"; id: string; boxed?: boolean }) {
  const { confirm, toast } = useDialogs();
  const base = `/api/crm/files/${scope}/${id}`;
  const { live, items, setItems, failed, change } = useList<CrmFile>(base);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  if (!live) return boxed ? <Panel title="Files"><Unavailable what="Files"/></Panel> : <Unavailable what="Files"/>;

  const upload = async (files: FileList | null) => {
    if (!files?.length || busy) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        if (file.size === 0) { toast(`${file.name} is empty`, "error"); continue; }
        if (file.size > MAX_FILE) { toast(`${file.name} is over 25 MB`, "error"); continue; }
        const start = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: file.name, type: file.type, size: file.size }) });
        const begun = await start.json().catch(() => null);
        if (!start.ok) { toast(begun?.error ?? `Could not upload ${file.name}`, "error"); continue; }
        const form = new FormData(); form.append("cacheControl", "3600"); form.append("", file);
        const put = await fetch(begun.uploadUrl, { method: "PUT", body: form });
        if (!put.ok) { toast(`Could not upload ${file.name}`, "error"); continue; }
        const done = await fetch(`${base}/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileId: begun.fileId, name: file.name, type: file.type }) });
        const list = await done.json().catch(() => null);
        if (!done.ok) { toast(list?.error ?? `Could not upload ${file.name}`, "error"); continue; }
        setItems(list as CrmFile[]); toast(`${file.name} uploaded`);
      }
    } catch { toast("The upload was interrupted. Try again.", "error"); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const download = async (f: CrmFile) => {
    const r = await fetch(`/api/crm/file/${f.id}`, { cache: "no-store" });
    const b = await r.json().catch(() => null);
    if (!r.ok) { toast(b?.error ?? "That file could not be opened.", "error"); return; }
    const a = document.createElement("a"); a.href = b.url; a.rel = "noopener"; document.body.append(a); a.click(); a.remove();
  };
  const remove = async (f: CrmFile) => {
    if (await confirm({ title: `Delete ${f.name}?`, message: "The file is removed for good. This cannot be undone.", confirmLabel: "Delete", tone: "danger" }) && await change("DELETE", `/api/crm/file/${f.id}`)) setItems(list => (list ?? []).filter(x => x.id !== f.id));
  };

  const body = <>
    <div className="rt-compose">
      <input ref={input} type="file" multiple hidden onChange={e => void upload(e.target.files)}/>
      <button type="button" className="button primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={16}/>{busy ? "Uploading…" : "Upload file"}</button>
    </div>
    {!items ? <Loading failed={failed}/> : items.length === 0 ? <Empty>No files yet. Files can be up to 25 MB.</Empty> : items.map(f => <div className="rt-row" key={f.id} style={{ alignItems: "center" }}>
      <FileText size={18} color="var(--muted)"/>
      <span className="rt-main"><b>{f.name}</b><small>{formatSize(f.size)} · {f.by}</small></span>
      <time className="rt-time">{formatWhen(f.at)}</time>
      <button type="button" className="icon-button" aria-label={`Download ${f.name}`} onClick={() => void download(f)}><Download size={15}/></button>
      <button type="button" className="icon-button" aria-label={`Delete ${f.name}`} onClick={() => void remove(f)}><Trash2 size={15}/></button>
    </div>)}
  </>;
  return boxed ? <Panel title="Files">{body}</Panel> : <div>{body}</div>;
}
