"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal } from "lucide-react";
import { Select, usePopover } from "@/_components/controls";
import { activeFilterCount, NO_EMAIL_FILTERS, type EmailFilters } from "@/_lib/email-filters";

const label = { display: "block", color: "var(--muted)", fontSize: 11, margin: "0 0 6px" } as const;

/** The sliders button beside the email search, with the menu it opens. */
export function EmailFilterMenu({ value, onChange, clients, projects }: {
  value: EmailFilters; onChange: (next: EmailFilters) => void;
  clients: { id: string; name: string }[]; projects: { id: string; name: string; clientId: string }[];
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const placement = usePopover(open, trigger, 400);
  const count = activeFilterCount(value);
  const set = (patch: Partial<EmailFilters>) => onChange({ ...value, ...patch });

  // Close on a click outside, but not on a click inside one of the dropdown lists this menu opens.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || trigger.current?.contains(target) || (target as Element).closest?.(".select-list")) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const projectChoices = value.clientId ? projects.filter(p => p.clientId === value.clientId) : projects;

  return <>
    <button type="button" ref={trigger} className="icon-button" aria-label="Filter emails" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ position: "relative", ...(count ? { borderColor: "var(--green)", color: "var(--green)" } : {}) }}>
      <SlidersHorizontal size={17}/>
      {count > 0 && <span aria-hidden style={{ position: "absolute", top: -6, right: -6, minWidth: 16, height: 16, borderRadius: 8, padding: "0 4px", background: "var(--green)", color: "#fff", fontSize: 10, fontWeight: 700, display: "grid", placeItems: "center" }}>{count}</span>}
    </button>
    {open && placement && createPortal(
      <div ref={panel} role="dialog" aria-label="Filter emails" className="popover" style={{ position: "fixed", left: Math.max(12, Math.min(placement.left, window.innerWidth - 312)), width: 300, padding: 16, ...(placement.above ? { bottom: window.innerHeight - placement.top } : { top: placement.top }) }}>
        <div style={{ display: "grid", gap: 14 }}>
          <div><span style={label}>Client</span>
            <Select className="select" style={{ width: "100%" }} aria-label="Client" value={value.clientId} onChange={e => set({ clientId: e.target.value, projectId: "" })}>
              <option value="">All clients</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select></div>
          <div><span style={label}>Project</span>
            <Select className="select" style={{ width: "100%" }} aria-label="Project" value={value.projectId} onChange={e => set({ projectId: e.target.value })}>
              <option value="">All projects</option>{projectChoices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select></div>
          <div><span style={label}>Attachments</span>
            <Select className="select" style={{ width: "100%" }} aria-label="Attachments" value={value.attachments} onChange={e => set({ attachments: e.target.value as EmailFilters["attachments"] })}>
              <option value="any">Any</option><option value="with">With attachments</option><option value="without">Without attachments</option>
            </Select></div>
          <label className="check-row" style={{ paddingTop: 0 }}><input type="checkbox" checked={value.starred} onChange={e => set({ starred: e.target.checked })}/><span>Starred only</span></label>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16 }}>
          <button type="button" className="button outline" disabled={count === 0} onClick={() => onChange(NO_EMAIL_FILTERS)}>Clear filters</button>
          <button type="button" className="button" onClick={() => setOpen(false)}>Done</button>
        </div>
      </div>, document.body)}
  </>;
}
