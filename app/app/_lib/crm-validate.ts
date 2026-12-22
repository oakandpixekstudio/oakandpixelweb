import { z } from "zod";
import type { Entity } from "./crm-service";

/** What the browser may send. Anything else is rejected before it reaches the database. */
const text = z.string().max(20_000);
const short = z.string().max(300);
const money = z.number().finite().min(0).max(1e12);
const percent = z.number().finite().min(0).max(100);

const contact = z.object({ id: short, name: short.min(1), role: short, email: short.min(1), phone: short, primary: z.boolean() });
const client = z.object({
  id: short, name: short.min(1), initials: z.string().max(8), service: short, status: z.enum(["Active", "Proposal", "Discovery", "On Hold"]),
  contact: short, email: short, phone: short, industry: short, pipeline: money, billed: money, since: short.optional(), contacts: z.array(contact).max(100).optional(),
});
const project = z.object({
  id: short, name: short.min(1), clientId: short, service: short, stage: z.enum(["Backlog", "To Do", "In Progress", "In Review", "Completed"]),
  progress: percent, due: short, start: short.optional(), manager: short, description: text,
});
const opportunity = z.object({ id: short, clientId: short, name: short.min(1), service: short, stage: z.enum(["Lead", "Qualified", "Proposal", "Negotiation", "Won"]), value: money, owner: short });
const task = z.object({
  id: short, title: short.min(1), projectId: short, assignee: short, priority: z.enum(["Low", "Medium", "High"]),
  status: z.enum(["To Do", "In Progress", "In Review", "Completed"]), due: short, progress: percent, description: text,
});
const email = z.object({
  id: short, clientId: z.string().max(100), projectId: z.string().max(100).optional(), folder: z.enum(["Inbox", "Sent", "Drafts", "Scheduled", "Archive", "Junk", "Trash"]),
  from: short, subject: text, preview: text, body: z.string().max(500_000), time: short, unread: z.boolean().optional(), starred: z.boolean().optional(),
  attachments: z.array(short).optional(), html: z.string().max(1_000_000).optional(), to: z.array(short).max(200).optional(), cc: z.array(short).max(200).optional(),
  bcc: z.array(short).max(200).optional(), scheduledFor: short.optional(),
});
const template = z.object({ id: short, name: short.min(1), type: z.enum(["Email", "Proposal", "Quote", "Contract", "Report", "Other"]), service: short, updated: short, body: z.string().max(200_000) });
const invoice = z.object({
  id: z.string().regex(/^[A-Za-z0-9-]{1,40}$/), clientId: short, projectId: short.optional(), status: z.enum(["Draft", "Sent", "Paid", "Overdue"]), issueDate: short, dueDate: short,
  taxRate: percent, paid: money, items: z.array(z.object({ description: short, quantity: z.number().finite().positive().max(1e9), unitPrice: money })).max(200),
});

const full = { clients: client, projects: project, opportunities: opportunity, tasks: task, emails: email, templates: template, invoices: invoice } as const;

export const parseEntity = (entity: Entity, body: unknown) => full[entity].safeParse(body);
/** A patch is any subset of the record's fields, never the id. */
export const parsePatch = (entity: Entity, body: unknown) => (full[entity] as z.ZodObject).omit({ id: true }).partial().strict().safeParse(body);
export const signatureSchema = z.object({ html: z.string().max(100_000), banner: z.string().max(2_000_000).optional(), enabled: z.boolean() });
