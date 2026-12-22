"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal } from "lucide-react";
import { usePopover } from "./controls";

/** The label that sits above each choice in a filter menu. */
export const filterLabel = { display: "block", color: "var(--muted)", fontSize: 11, margin: "0 0 6px" } as const;

/**
 * The sliders button beside a search box, and the menu it opens. `count` is how many choices are on (shown as a badge);
 * the choices themselves are the children. The menu stays open while a dropdown inside it is used.
 */
export function FilterMenu({ label, count, onClear, children }: { label: string; count: number; onClear: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const placement = usePopover(open, trigger, 400);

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

  return <>
    <button type="button" ref={trigger} className="icon-button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ position: "relative", ...(count ? { borderColor: "var(--green)", color: "var(--green)" } : {}) }}>
      <SlidersHorizontal size={17}/>
      {count > 0 && <span aria-hidden style={{ position: "absolute", top: -6, right: -6, minWidth: 16, height: 16, borderRadius: 8, padding: "0 4px", background: "var(--green)", color: "#fff", fontSize: 10, fontWeight: 700, display: "grid", placeItems: "center" }}>{count}</span>}
    </button>
    {open && placement && createPortal(
      <div ref={panel} role="dialog" aria-label={label} className="popover" style={{ position: "fixed", left: Math.max(12, Math.min(placement.left, window.innerWidth - 312)), width: 300, padding: 16, ...(placement.above ? { bottom: window.innerHeight - placement.top } : { top: placement.top }) }}>
        <div style={{ display: "grid", gap: 14 }}>{children}</div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16 }}>
          <button type="button" className="button outline" disabled={count === 0} onClick={onClear}>Clear filters</button>
          <button type="button" className="button" onClick={() => setOpen(false)}>Done</button>
        </div>
      </div>, document.body)}
  </>;
}
