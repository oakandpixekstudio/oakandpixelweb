import { describe, expect, it } from "vitest";
import { htmlToText, parseEvent, parseSender, verifySignature } from "@/_lib/crm-inbound";

// Signed with the real `svix` library, so this proves we match what Resend sends.
const vector = {
  secret: "whsec_dGVzdC1zZWNyZXQta2V5LTAxMjM0NTY3ODlhYmNkZWY=",
  body: '{"type":"email.received","data":{"email_id":"56761188-7520-42d8-8898-ff6fc54ce618","from":"Ada <ada@example.com>"}}',
  id: "msg_test123", timestamp: "1797948000", signature: "v1,LbqOKEtHuRV1MBTx4lW+qXFlYRWhPJAPsm2N7O9aQXg=",
};
const at = Number(vector.timestamp) * 1000;
const headers = { id: vector.id, timestamp: vector.timestamp, signature: vector.signature };

describe("verifySignature", () => {
  it("accepts a genuine Svix signature", () => { expect(verifySignature(vector.body, headers, vector.secret, at)).toBe(true); });
  it("accepts it when one of several signatures matches", () => {
    expect(verifySignature(vector.body, { ...headers, signature: `v1,AAAA ${vector.signature}` }, vector.secret, at)).toBe(true);
  });
  it("rejects a changed body", () => { expect(verifySignature(vector.body.replace("Ada", "Eve"), headers, vector.secret, at)).toBe(false); });
  it("rejects the wrong secret", () => { expect(verifySignature(vector.body, headers, "whsec_" + Buffer.from("other-secret").toString("base64"), at)).toBe(false); });
  it("rejects a replay outside the five-minute window", () => {
    expect(verifySignature(vector.body, headers, vector.secret, at + 6 * 60_000)).toBe(false);
    expect(verifySignature(vector.body, headers, vector.secret, at + 4 * 60_000)).toBe(true);
  });
  it("rejects missing or malformed headers", () => {
    expect(verifySignature(vector.body, { ...headers, signature: "" }, vector.secret, at)).toBe(false);
    expect(verifySignature(vector.body, { ...headers, id: "" }, vector.secret, at)).toBe(false);
    expect(verifySignature(vector.body, { ...headers, timestamp: "soon" }, vector.secret, at)).toBe(false);
    expect(verifySignature(vector.body, headers, "", at)).toBe(false);
  });
});

describe("parseSender", () => {
  it("splits a display name from the address", () => {
    expect(parseSender('"Ada Lovelace" <Ada@Example.com>', "")).toEqual({ name: "Ada Lovelace", address: "ada@example.com" });
    expect(parseSender("Ada <ada@example.com>", "")).toEqual({ name: "Ada", address: "ada@example.com" });
  });
  it("handles a bare address and the webhook fallback", () => {
    expect(parseSender("ada@example.com", "")).toEqual({ name: "", address: "ada@example.com" });
    expect(parseSender("", "Ada@Example.com")).toEqual({ name: "", address: "ada@example.com" });
  });
});

describe("htmlToText", () => {
  it("keeps the words, breaks lines and drops markup, scripts and styles", () => {
    expect(htmlToText("<style>p{}</style><p>Hi &amp; welcome</p><p>Line two<br>three</p><script>x()</script>")).toBe("Hi & welcome\nLine two\nthree");
  });
});

describe("parseEvent", () => {
  it("reads an email.received event", () => { expect(parseEvent(vector.body)).toEqual({ type: "email.received", delivery: { emailId: "56761188-7520-42d8-8898-ff6fc54ce618", from: "Ada <ada@example.com>" } }); });
  it("ignores other event types and a missing id", () => {
    expect(parseEvent('{"type":"email.delivered","data":{"email_id":"x"}}')).toEqual({ type: "email.delivered" });
    expect(parseEvent('{"type":"email.received","data":{}}')).toEqual({ type: "email.received" });
  });
  it("returns null for junk", () => { expect(parseEvent("not json")).toBeNull(); });
});
