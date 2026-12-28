"use client";

import { Select } from "@/_components/controls";
import { FilterMenu, filterLabel } from "@/_components/filter-menu";

export const ALL_TEMPLATE_TYPES = "All";
export const ALL_TEMPLATE_SERVICES = "All Services";
const TYPES = ["Email", "Proposal", "Quote", "Contract", "Report", "Other"];

/** The filter menu beside the template search. It edits the same type and service filters as the sidebar. */
export function TemplateFilterMenu({ type, service, services, onType, onService }: {
  type: string; service: string; services: string[]; onType: (type: string) => void; onService: (service: string) => void;
}) {
  const count = (type !== ALL_TEMPLATE_TYPES ? 1 : 0) + (service !== ALL_TEMPLATE_SERVICES ? 1 : 0);
  return <FilterMenu label="Filter templates" count={count} onClear={() => { onType(ALL_TEMPLATE_TYPES); onService(ALL_TEMPLATE_SERVICES); }}>
    <div><span style={filterLabel}>Type</span>
      <Select className="select" style={{ width: "100%" }} aria-label="Template type" value={type} onChange={e => onType(e.target.value)}>
        <option value={ALL_TEMPLATE_TYPES}>All types</option>{TYPES.map(x => <option key={x} value={x}>{x}</option>)}
      </Select></div>
    <div><span style={filterLabel}>Service</span>
      <Select className="select" style={{ width: "100%" }} aria-label="Template service" value={service} onChange={e => onService(e.target.value)}>
        <option value={ALL_TEMPLATE_SERVICES}>All services</option>{services.map(s => <option key={s} value={s}>{s}</option>)}
      </Select></div>
  </FilterMenu>;
}
