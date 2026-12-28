import { describe, expect, it } from "vitest";
import { buildPayload, inlineDataImages, mailSchema, stripCrmImages, textVersion, threadHeaders } from "@/_lib/crm-mail";
import { rewriteInlineImages } from "@/_lib/crm-inbound";
import { sanitizeHtml } from "@/_lib/sanitize-html";

const base = { requestId: "11111111-1111-4111-8111-111111111111", to: ["ada@example.com"], cc: [], bcc: [], subject: "Re: Hello", html: "<div>Thanks!</div>", attachments: [] };
const sender = { name: "Oak & Pixel Studio", address: "info@oakandpixel.co.za", replyTo: "info@oakandpixel.co.za", bccSelf: false };

describe("mailSchema", () => {
  it("accepts a normal reply", () => { expect(mailSchema.safeParse(base).success).toBe(true); });
  it("needs a recipient and valid addresses", () => {
    expect(mailSchema.safeParse({ ...base, to: [] }).success).toBe(false);
    expect(mailSchema.safeParse({ ...base, to: ["not-an-address"] }).success).toBe(false);
  });
  it("caps attachments at 3 MB in total", () => {
    const big = { name: "a.bin", type: "", base64: "A".repeat(4_200_000) };
    expect(mailSchema.safeParse({ ...base, attachments: [big] }).success).toBe(false);
    expect(mailSchema.safeParse({ ...base, attachments: [{ name: "a.txt", type: "text/plain", base64: "aGVsbG8=" }] }).success).toBe(true);
  });
});

describe("buildPayload", () => {
  it("sets the sender, reply-to, text version and thread headers", () => {
    const p = buildPayload(mailSchema.parse(base), sender, { "In-Reply-To": "<a@x>", References: "<a@x>" });
    expect(p.from).toBe("Oak & Pixel Studio <info@oakandpixel.co.za>");
    expect(p.reply_to).toBe("info@oakandpixel.co.za");
    expect(p.text).toBe("Thanks!");
    expect(p.headers).toEqual({ "In-Reply-To": "<a@x>", References: "<a@x>" });
    expect(p.bcc).toBeUndefined();
  });
  it("copies the sender when Bcc yourself is on, without duplicating", () => {
    const p = buildPayload(mailSchema.parse({ ...base, bcc: ["info@oakandpixel.co.za"] }), { ...sender, bccSelf: true });
    expect(p.bcc).toEqual(["info@oakandpixel.co.za"]);
  });
  it("sends attachments as filename and content", () => {
    const p = buildPayload(mailSchema.parse({ ...base, attachments: [{ name: "a.txt", type: "text/plain", base64: "aGVsbG8=" }] }), sender);
    expect(p.attachments).toEqual([{ filename: "a.txt", content: "aGVsbG8=" }]);
  });
});

describe("inlineDataImages", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  it("turns an embedded picture into an inline attachment the message points at", () => {
    const { html, images } = inlineDataImages(`<p>Hi</p><div><img src="data:image/png;base64,${png}" alt="Email banner" style="max-width: 100%"></div>`);
    expect(images).toEqual([{ filename: "image-1.png", content: png, content_id: "inline-1@oakandpixel", content_type: "image/png" }]);
    expect(html).toBe('<p>Hi</p><div><img src="cid:inline-1@oakandpixel" alt="Email banner" style="max-width: 100%"></div>');
  });
  it("shares one attachment between identical pictures and leaves normal links alone", () => {
    const tag = `<img src='data:image/jpeg;base64,${png}'>`;
    const { html, images } = inlineDataImages(`${tag}${tag}<img src="https://example.com/a.png">`);
    expect(images).toHaveLength(1);
    expect(images[0].filename).toBe("image-1.jpeg");
    expect(html).toBe(`<img src='cid:inline-1@oakandpixel'><img src='cid:inline-1@oakandpixel'><img src="https://example.com/a.png">`);
  });
  it("does nothing to a message without embedded pictures", () => expect(inlineDataImages("<p>Hello</p>")).toEqual({ html: "<p>Hello</p>", images: [] }));
  it("keeps a big embedded banner out of the message body, so Gmail does not clip it", () => {
    const big = "A".repeat(285_000);
    const p = buildPayload(mailSchema.parse({ ...base, html: `<p>Hi</p><img src="data:image/png;base64,${big}">` }), sender);
    expect(String(p.html).length).toBeLessThan(1_000);
    expect(p.attachments).toEqual([{ filename: "image-1.png", content: big, content_id: "inline-1@oakandpixel", content_type: "image/png" }]);
  });
  it("sends it after the user's own attachments", () => {
    const p = buildPayload(mailSchema.parse({ ...base, html: `<img src="data:image/png;base64,${png}">`, attachments: [{ name: "a.txt", type: "text/plain", base64: "aGVsbG8=" }] }), sender);
    expect((p.attachments as { filename: string }[]).map(a => a.filename)).toEqual(["a.txt", "image-1.png"]);
  });
});

describe("stripCrmImages", () => {
  it("drops pictures only the CRM can load, and keeps real ones", () => {
    const html = '<p>Hi</p><img src="/api/crm/email-asset/abc" alt="x"><img src="https://example.com/a.png">';
    expect(stripCrmImages(html)).toBe('<p>Hi</p><img src="https://example.com/a.png">');
  });
});

describe("textVersion", () => {
  it("keeps the words and line breaks", () => { expect(textVersion("<div>One</div><div>Two &amp; three<br>four</div>")).toBe("One\nTwo & three\nfour"); });
});

describe("threadHeaders", () => {
  it("replies to the message id and extends the chain", () => {
    expect(threadHeaders("<c@x>", "<a@x> <b@x>")).toEqual({ "In-Reply-To": "<c@x>", References: "<a@x> <b@x> <c@x>" });
  });
  it("skips ids we made up", () => {
    expect(threadHeaders("resend:123", "")).toBeUndefined();
    expect(threadHeaders("", "")).toBeUndefined();
  });
});

describe("rewriteInlineImages", () => {
  const files = [{ rowId: "r1", contentId: "logo", path: "mail/x/r1-logo.png" }, { rowId: "r2", contentId: "lost", path: null }];
  it("points saved cid images at the CRM copy", () => {
    expect(rewriteInlineImages('<img src="cid:logo"> <img src=\'cid:LOGO\'>', files)).toBe('<img src="/api/crm/email-asset/r1"> <img src=\'/api/crm/email-asset/r1\'>');
  });
  it("leaves unsaved or unknown images alone", () => {
    expect(rewriteInlineImages('<img src="cid:lost"><img src="cid:other">', files)).toBe('<img src="cid:lost"><img src="cid:other">');
  });
});

describe("sanitizeHtml for received mail", () => {
  it("shows the CRM's own image links, https images and tables", () => {
    const id = "123e4567-e89b-12d3-a456-426614174000";
    const out = sanitizeHtml(`<table width="600" bgcolor="#fff"><tr><td align="center"><img src="/api/crm/email-asset/${id}"><img src="https://example.com/a.png"></td></tr></table>`);
    expect(out).toContain(`src="/api/crm/email-asset/${id}"`);
    expect(out).toContain('src="https://example.com/a.png"');
    expect(out).toContain("<table");
    expect(out).toContain('align="center"');
  });
  it("still removes scripts, handlers, other local paths and javascript links", () => {
    const out = sanitizeHtml('<script>x()</script><img src="/api/crm/state"><img src="http://tracker.test/p.gif"><a href="javascript:alert(1)" onclick="x()">go</a><table onclick="x()"><tr><td style="background:url(x)">t</td></tr></table>');
    expect(out).not.toMatch(/script|onclick|javascript|<img|url\(/i);
  });
});
