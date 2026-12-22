import { describe, expect, it } from "vitest";
import { headline } from "@/_lib/crm-feed";

describe("headline", () => {
  it("names creations by record type", () => {
    expect(headline("client", "created", "Client created")).toBe("New client added");
    expect(headline("project", "created", "")).toBe("Project created");
    expect(headline("opportunity", "created", "")).toBe("Opportunity added");
    expect(headline("invoice", "created", "INV-1 created")).toBe("Invoice created");
  });
  it("says where a record moved to", () => {
    expect(headline("project", "status_changed", "Moved from To Do to In Progress")).toBe("Project moved to In Progress");
    expect(headline("task", "status_changed", "Status changed from To Do to Completed")).toBe("Task marked Completed");
    expect(headline("opportunity", "status_changed", "Moved from Lead to Qualified")).toBe("Deal moved to Qualified");
    expect(headline("invoice", "status_changed", "Status changed from Sent to Paid")).toBe("Invoice marked Paid");
  });
  it("uses the stored wording for payments, files and email", () => {
    expect(headline("invoice", "payment_recorded", "R650.00 received")).toBe("Payment received");
    expect(headline("invoice", "payment_voided", "")).toBe("Payment reversed");
    expect(headline("client", "file_added", "File added: brief.pdf")).toBe("File added: brief.pdf");
    expect(headline("email", "created", "Email sent")).toBe("Email sent");
  });
  it("falls back to something readable for events it does not know", () => {
    expect(headline("client", "status_changed", "")).toBe("Status changed");
    expect(headline("task", "reopened", "")).toBe("Reopened");
  });
});
