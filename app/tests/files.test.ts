import { describe, expect, it } from "vitest";
import { MAX_BYTES, confirmSchema, isFileScope, pathFor, safeName, startSchema } from "@/_lib/crm-files";
import { formatSize } from "@/_features/related-tabs";

describe("safeName", () => {
  it("keeps the extension and drops characters storage rejects", () => {
    expect(safeName("Brief – v1 (final).txt")).toBe("Brief_v1_final.txt");
    expect(safeName("../../etc/passwd")).toBe("etcpasswd");
    expect(safeName("???")).toBe("file");
  });
  it("shortens very long names from the front, keeping the extension", () => {
    const n = safeName(`${"a".repeat(300)}.pdf`);
    expect(n.length).toBe(100);
    expect(n.endsWith(".pdf")).toBe(true);
  });
});

describe("pathFor", () => {
  it("is deterministic and scoped to the record", () => {
    expect(pathFor("client", "c1", "f1", "a b.txt")).toBe("client/c1/f1-a_b.txt");
  });
});

describe("upload input", () => {
  it("accepts files up to 25 MB and refuses empty or larger ones", () => {
    expect(startSchema.safeParse({ name: "a.txt", size: 1 }).success).toBe(true);
    expect(startSchema.safeParse({ name: "a.txt", size: MAX_BYTES }).success).toBe(true);
    expect(startSchema.safeParse({ name: "a.txt", size: MAX_BYTES + 1 }).success).toBe(false);
    expect(startSchema.safeParse({ name: "a.txt", size: 0 }).success).toBe(false);
    expect(startSchema.safeParse({ name: "  ", size: 5 }).success).toBe(false);
  });
  it("needs a real file id to confirm", () => {
    expect(confirmSchema.safeParse({ fileId: "nope", name: "a.txt" }).success).toBe(false);
    expect(confirmSchema.safeParse({ fileId: crypto.randomUUID(), name: "a.txt" }).success).toBe(true);
  });
  it("only allows clients, projects and tasks", () => {
    expect(["client", "project", "task"].every(isFileScope)).toBe(true);
    expect(isFileScope("invoice")).toBe(false);
  });
});

describe("formatSize", () => {
  it("reads naturally", () => {
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(2048)).toBe("2.0 KB");
    expect(formatSize(300 * 1024)).toBe("300 KB");
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
