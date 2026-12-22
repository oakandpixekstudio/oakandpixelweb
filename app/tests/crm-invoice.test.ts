import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailNotConfiguredError, resendPayload, sendInvoice, sendSchema } from "@/_lib/crm-invoice";

const id = "7b0f3a52-3e8a-4f0e-9d6b-2f7a5a1c9e10";

describe("sendSchema", () => {
  it("needs an address and a request id", () => {
    expect(sendSchema.safeParse({ to: [], message: "", requestId: id }).success).toBe(false);
    expect(sendSchema.safeParse({ to: ["a@b.co"], requestId: "nope" }).success).toBe(false);
    expect(sendSchema.safeParse({ to: ["not-an-email"], requestId: id }).success).toBe(false);
  });
  it("accepts a normal send and defaults the message", () => {
    const r = sendSchema.parse({ to: [" a@b.co "], requestId: id });
    expect(r).toEqual({ to: ["a@b.co"], message: "", requestId: id });
  });
  it("caps the number of recipients", () => {
    expect(sendSchema.safeParse({ to: Array.from({ length: 6 }, (_, i) => `a${i}@b.co`), requestId: id }).success).toBe(false);
  });
});

describe("resendPayload", () => {
  const payload = resendPayload({ from: "Studio <info@x.co>", to: ["c@d.co"], subject: "Invoice 1", message: "Hi <b>Sam</b>,\n\nPay & relax.", filename: "INV-1.pdf", pdfBase64: "AAAA", replyTo: "r@x.co", bcc: ["info@x.co"] });
  it("attaches the PDF and carries the addressing", () => {
    expect(payload).toMatchObject({ from: "Studio <info@x.co>", to: ["c@d.co"], bcc: ["info@x.co"], reply_to: "r@x.co", subject: "Invoice 1", attachments: [{ filename: "INV-1.pdf", content: "AAAA" }] });
  });
  it("escapes the message in the HTML and keeps it plain in the text", () => {
    expect(payload.html).toContain("Hi &lt;b&gt;Sam&lt;/b&gt;,");
    expect(payload.html).toContain("Pay &amp; relax.");
    expect(payload.html).not.toContain("<b>");
    expect(payload.text).toBe("Hi <b>Sam</b>,\n\nPay & relax.");
  });
  it("leaves out bcc and reply_to when not set", () => {
    const p = resendPayload({ from: "a", to: ["b@c.co"], subject: "s", message: "m", filename: "f.pdf", pdfBase64: "x" });
    expect(p).not.toHaveProperty("bcc"); expect(p).not.toHaveProperty("reply_to");
  });
});

describe("sendInvoice without an email key", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("says email is not set up, before touching the database", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(sendInvoice("INV-1", { to: ["a@b.co"], message: "", requestId: id })).rejects.toBeInstanceOf(EmailNotConfiguredError);
  });
});
