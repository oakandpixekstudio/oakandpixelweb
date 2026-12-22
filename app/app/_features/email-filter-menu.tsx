"use client";

import { Select } from "@/_components/controls";
import { FilterMenu, filterLabel } from "@/_components/filter-menu";
import { activeFilterCount, NO_EMAIL_FILTERS, type EmailFilters } from "@/_lib/email-filters";

/** The filter menu beside the email search. */
export function EmailFilterMenu({ value, onChange, clients, projects }: {
  value: EmailFilters; onChange: (next: EmailFilters) => void;
  clients: { id: string; name: string }[]; projects: { id: string; name: string; clientId: string }[];
}) {
  const set = (patch: Partial<EmailFilters>) => onChange({ ...value, ...patch });
  const projectChoices = value.clientId ? projects.filter(p => p.clientId === value.clientId) : projects;
  return <FilterMenu label="Filter emails" count={activeFilterCount(value)} onClear={() => onChange(NO_EMAIL_FILTERS)}>
    <div><span style={filterLabel}>Client</span>
      <Select className="select" style={{ width: "100%" }} aria-label="Client" value={value.clientId} onChange={e => set({ clientId: e.target.value, projectId: "" })}>
        <option value="">All clients</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select></div>
    <div><span style={filterLabel}>Project</span>
      <Select className="select" style={{ width: "100%" }} aria-label="Project" value={value.projectId} onChange={e => set({ projectId: e.target.value })}>
        <option value="">All projects</option>{projectChoices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select></div>
    <div><span style={filterLabel}>Attachments</span>
      <Select className="select" style={{ width: "100%" }} aria-label="Attachments" value={value.attachments} onChange={e => set({ attachments: e.target.value as EmailFilters["attachments"] })}>
        <option value="any">Any</option><option value="with">With attachments</option><option value="without">Without attachments</option>
      </Select></div>
    <label className="check-row" style={{ paddingTop: 0 }}><input type="checkbox" checked={value.starred} onChange={e => set({ starred: e.target.checked })}/><span>Starred only</span></label>
  </FilterMenu>;
}
