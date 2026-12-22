import { describe, expect, it } from "vitest";
import { activeFilterCount, applyEmailFilters, NO_EMAIL_FILTERS } from "@/_lib/email-filters";
import type { EmailMessage } from "@/_types";

const mail = (id: string, extra: Partial<EmailMessage>): EmailMessage => ({ id, clientId: "", folder: "Inbox", from: "x", subject: "s", preview: "p", body: "b", time: "", ...extra });
const emails = [
  mail("a", { clientId: "c1", projectId: "p1", attachments: ["a.pdf"], starred: true }),
  mail("b", { clientId: "c1", projectId: "p2" }),
  mail("c", { clientId: "c2", attachmentIds: ["f1"] }),
  mail("d", {}),
];
const ids = (f: Partial<typeof NO_EMAIL_FILTERS>) => applyEmailFilters(emails, { ...NO_EMAIL_FILTERS, ...f }).map(e => e.id);

describe("applyEmailFilters", () => {
  it("shows everything when no filter is on", () => expect(ids({})).toEqual(["a", "b", "c", "d"]));
  it("narrows by client and project", () => {
    expect(ids({ clientId: "c1" })).toEqual(["a", "b"]);
    expect(ids({ clientId: "c1", projectId: "p2" })).toEqual(["b"]);
  });
  it("splits mail with and without attachments", () => {
    expect(ids({ attachments: "with" })).toEqual(["a", "c"]);
    expect(ids({ attachments: "without" })).toEqual(["b", "d"]);
  });
  it("keeps only starred mail when asked", () => expect(ids({ starred: true })).toEqual(["a"]));
  it("combines the choices", () => expect(ids({ clientId: "c1", attachments: "with", starred: true })).toEqual(["a"]));
});

describe("activeFilterCount", () => {
  it("counts the choices that are on", () => {
    expect(activeFilterCount(NO_EMAIL_FILTERS)).toBe(0);
    expect(activeFilterCount({ clientId: "c1", projectId: "", attachments: "with", starred: true })).toBe(3);
  });
});
