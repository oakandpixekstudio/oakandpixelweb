import type { Client, Invoice, Project } from "@/_types";
import { isoDate } from "./crm-map";
import { totals } from "./invoice-math";

/** The figures on the Reports overview, worked out from the records the CRM already holds. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COLOURS = ["#06bd68", "#79e69f", "#8aa0a1", "#b9c5c5", "#e2e5e4"];

export type ReportStats = {
  revenueMtd: number;
  /** "+12%" or "-5%" against last month; undefined when last month had nothing to compare with. */
  revenueTrend?: string;
  invoiced: number;
  /** Last six months of invoiced revenue, in thousands of rand. */
  months: { m: string; v: number }[];
  services: { name: string; value: number; color: string }[];
  serviceTotal: number;
  activeClientPct: number | null;
  onSchedulePct: number | null;
  insights: { title: string; detail: string }[];
};

/** Compact rand: R1.24m, R640k, R950. */
export function compactRand(value: number) {
  const v = Math.abs(value);
  return `${value < 0 ? "-" : ""}R${v >= 1e6 ? `${(v / 1e6).toFixed(2)}m` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : Math.round(v)}`;
}

export function reportStats(data: { clients: Client[]; projects: Project[]; invoices: Invoice[] }, now = new Date()): ReportStats {
  const { clients, projects, invoices } = data;
  const sast = new Date(now.getTime() + 2 * 3600e3); // South African time
  const year = sast.getUTCFullYear(), month = sast.getUTCMonth();
  const key = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`;

  // A draft has not been issued, so it is not revenue.
  const issued = invoices.filter(i => i.status !== "Draft");
  const amount = (i: Invoice) => totals(i.items, i.taxRate, i.paid).total;
  const byMonth = new Map<string, number>();
  for (const i of issued) { const d = isoDate(i.issueDate); if (d) byMonth.set(d.slice(0, 7), (byMonth.get(d.slice(0, 7)) ?? 0) + amount(i)); }

  const thisKey = key(year, month), prevKey = month === 0 ? key(year - 1, 11) : key(year, month - 1);
  const revenueMtd = byMonth.get(thisKey) ?? 0, previous = byMonth.get(prevKey) ?? 0;
  const change = previous > 0 ? Math.round((revenueMtd - previous) / previous * 100) : null;

  const months = Array.from({ length: 6 }, (_, back) => {
    const idx = month - (5 - back), y = year + Math.floor(idx / 12), m = ((idx % 12) + 12) % 12;
    return { m: MONTHS[m], v: Math.round((byMonth.get(key(y, m)) ?? 0) / 100) / 10 };
  });

  const byService = new Map<string, number>();
  for (const i of issued) {
    const service = projects.find(p => p.id === i.projectId)?.service || clients.find(c => c.id === i.clientId)?.service || "Other";
    byService.set(service, (byService.get(service) ?? 0) + amount(i));
  }
  const serviceTotal = [...byService.values()].reduce((s, v) => s + v, 0);
  const ranked = [...byService.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 4), rest = ranked.slice(4).reduce((s, [, v]) => s + v, 0);
  const slices = rest > 0 ? [...top, ["Other", rest] as [string, number]] : top;
  const services = serviceTotal > 0 ? slices.map(([name, v], i) => ({ name, value: Math.round(v / serviceTotal * 100), color: COLOURS[i] })) : [];

  const activeClientPct = clients.length ? Math.round(clients.filter(c => c.status === "Active").length / clients.length * 100) : null;

  const today = `${sast.getUTCFullYear()}-${String(sast.getUTCMonth() + 1).padStart(2, "0")}-${String(sast.getUTCDate()).padStart(2, "0")}`;
  const dated = projects.filter(p => p.stage !== "Completed").map(p => isoDate(p.due)).filter((d): d is string => !!d);
  const onSchedulePct = dated.length ? Math.round(dated.filter(d => d >= today).length / dated.length * 100) : null;

  const insights: ReportStats["insights"] = [
    change === null
      ? { title: "Revenue this month", detail: revenueMtd > 0 ? `${compactRand(revenueMtd)} invoiced so far. There is no earlier month to compare with.` : "Nothing invoiced yet this month." }
      : { title: `Revenue ${change >= 0 ? "up" : "down"} ${Math.abs(change)}%`, detail: `${compactRand(revenueMtd)} vs ${compactRand(previous)} last month.` },
    onSchedulePct === null
      ? { title: "Project delivery", detail: "No active projects with a due date." }
      : { title: onSchedulePct >= 80 ? "Project delivery on track" : "Projects running late", detail: `${onSchedulePct}% of active projects are on schedule.` },
    activeClientPct === null
      ? { title: "Clients", detail: "No clients yet." }
      : { title: `${activeClientPct}% of clients active`, detail: `${clients.filter(c => c.status === "Active").length} of ${clients.length} clients are active.` },
  ];

  return {
    revenueMtd,
    revenueTrend: change === null ? undefined : `${change >= 0 ? "+" : ""}${change}%`,
    invoiced: issued.reduce((s, i) => s + amount(i), 0),
    months, services, serviceTotal, activeClientPct, onSchedulePct, insights,
  };
}
