import { describe, expect, it } from "vitest";
import { clientFigures } from "@/_lib/client-figures";

const inv = (clientId: string, status: "Draft" | "Sent" | "Paid" | "Overdue", amount: number, paid = 0) => ({ clientId, status, items: [{ description: "x", quantity: 1, unitPrice: amount }], taxRate: 15, paid });

describe("clientFigures", () => {
  it("counts only this client's open opportunities as pipeline", () => {
    const opps = [{ clientId: "a", stage: "Lead", value: 1000 }, { clientId: "a", stage: "Won", value: 5000 }, { clientId: "a", stage: "lost", value: 700 }, { clientId: "b", stage: "Lead", value: 900 }];
    expect(clientFigures("a", opps, []).pipeline).toBe(1000);
  });
  it("bills everything but drafts, including VAT", () => {
    const f = clientFigures("a", [], [inv("a", "Sent", 1000), inv("a", "Draft", 9999), inv("b", "Sent", 500)]);
    expect(f.billed).toBe(1150);
  });
  it("works out paid and outstanding, never counting more paid than billed", () => {
    const f = clientFigures("a", [], [inv("a", "Paid", 1000, 5000), inv("a", "Sent", 1000, 150)]);
    expect(f.billed).toBe(2300);
    expect(f.paid).toBe(1300);
    expect(f.outstanding).toBe(1000);
  });
  it("is all zero for a client with nothing yet", () => {
    expect(clientFigures("a", [], [])).toEqual({ pipeline: 0, billed: 0, paid: 0, outstanding: 0 });
  });
});
