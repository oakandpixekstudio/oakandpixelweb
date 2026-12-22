import { describe, expect, it } from "vitest";
import { decodeScreenshot } from "@/_lib/crm-audits";
import { changeSince } from "@/_features/website-audit";

const tiny = Buffer.from("hello").toString("base64");

describe("decodeScreenshot", () => {
  it("accepts jpeg, png and webp data URIs", () => {
    expect(decodeScreenshot(`data:image/jpeg;base64,${tiny}`)).toMatchObject({ type: "image/jpeg", ext: "jpg" });
    expect(decodeScreenshot(`data:image/png;base64,${tiny}`)?.ext).toBe("png");
    expect(decodeScreenshot(`data:image/webp;base64,${tiny}`)?.ext).toBe("webp");
  });
  it("refuses anything else, including scripts dressed as images", () => {
    expect(decodeScreenshot(undefined)).toBeNull();
    expect(decodeScreenshot("https://example.com/a.png")).toBeNull();
    expect(decodeScreenshot(`data:image/svg+xml;base64,${tiny}`)).toBeNull();
    expect(decodeScreenshot("data:image/png;base64,")).toBeNull();
    expect(decodeScreenshot(`data:text/html;base64,${tiny}`)).toBeNull();
  });
});

describe("changeSince", () => {
  const item = (finalUrl: string, overall: number) => ({ id: finalUrl + overall, url: finalUrl, finalUrl, preparedFor: "", auditedAt: "2026-12-22T10:00:00Z", overall, source: "quick" as const });
  const list = [item("https://www.acme.co.za/", 80), item("https://other.com/", 50), item("https://acme.co.za/home", 72), item("https://acme.co.za/", 60)];
  it("compares with the previous audit of the same site, ignoring www and path", () => {
    expect(changeSince(list, 0)).toBe(8);
    expect(changeSince(list, 2)).toBe(12);
  });
  it("has nothing to compare for a first audit", () => {
    expect(changeSince(list, 1)).toBeNull();
    expect(changeSince(list, 3)).toBeNull();
  });
});
