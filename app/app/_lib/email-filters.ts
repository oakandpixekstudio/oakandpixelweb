import type { EmailMessage } from "@/_types";

/** The choices in the Emails filter menu. They narrow whatever the folder, tab and search already show. */
export type EmailFilters = { clientId: string; projectId: string; attachments: "any" | "with" | "without"; starred: boolean };

export const NO_EMAIL_FILTERS: EmailFilters = { clientId: "", projectId: "", attachments: "any", starred: false };

/** How many choices are switched on, for the badge on the button. */
export const activeFilterCount = (f: EmailFilters) =>
  (f.clientId ? 1 : 0) + (f.projectId ? 1 : 0) + (f.attachments !== "any" ? 1 : 0) + (f.starred ? 1 : 0);

const hasAttachment = (e: EmailMessage) => (e.attachments?.length ?? e.attachmentIds?.length ?? 0) > 0;

export function applyEmailFilters(emails: EmailMessage[], f: EmailFilters): EmailMessage[] {
  return emails.filter(e =>
    (!f.clientId || e.clientId === f.clientId) &&
    (!f.projectId || e.projectId === f.projectId) &&
    (f.attachments === "any" || (f.attachments === "with") === hasAttachment(e)) &&
    (!f.starred || !!e.starred));
}
