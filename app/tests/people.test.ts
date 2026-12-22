import { describe, expect, it } from "vitest";
import { initialsOf } from "@/_lib/people";

describe("initialsOf", () => {
  it("takes the first letters of the first two words", () => {
    expect(initialsOf("Thandi Moyo")).toBe("TM");
    expect(initialsOf("Neo")).toBe("N");
  });
  it("skips symbols like the ampersand", () => {
    expect(initialsOf("Oak & Pixel Admin")).toBe("OP");
  });
  it("never returns an empty string", () => {
    expect(initialsOf("")).toBe("?");
    expect(initialsOf("& -")).toBe("?");
  });
});
