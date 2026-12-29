import { describe, expect, it } from "vitest";
import { buildBannerHtml, buildSignatureHtml, hasBanner } from "@/_components/signature-modal";

const withBanner = { html: "<div>Kind regards</div>", banner: "data:image/png;base64,AAAA", enabled: true };

describe("signature banner", () => {
  it("is part of the signature, and can be built on its own", () => {
    expect(buildSignatureHtml(withBanner)).toContain(buildBannerHtml(withBanner));
    expect(hasBanner(buildSignatureHtml(withBanner))).toBe(true);
  });
  it("is absent when the signature has no banner", () => {
    const plain = { ...withBanner, banner: undefined };
    expect(buildBannerHtml(plain)).toBe("");
    expect(hasBanner(buildSignatureHtml(plain))).toBe(false);
  });
  it("does not count a banner in a quoted earlier message", () => {
    expect(hasBanner(`<p>Hi</p><blockquote>${buildBannerHtml(withBanner)}</blockquote>`)).toBe(false);
    expect(hasBanner(`${buildSignatureHtml(withBanner)}<blockquote>${buildBannerHtml(withBanner)}</blockquote>`)).toBe(true);
  });
});
