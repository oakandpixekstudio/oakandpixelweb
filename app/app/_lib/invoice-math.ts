/** Invoice arithmetic and wording, with no server or PDF code, so the browser can use it too. */

export type PdfItem = { description: string; quantity: number; unitPrice: number };

export function totals(items: PdfItem[], taxRate: number, paid: number) {
  const subtotal = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const vat = subtotal * taxRate / 100, total = subtotal + vat;
  return { subtotal, vat, total, paid, balance: Math.max(0, total - paid) };
}

/** R1 234,50: space between thousands, comma for cents, as is usual in South Africa. */
export function money(value: number) {
  const [whole, cents] = Math.abs(value).toFixed(2).split(".");
  return `${value < 0 ? "-" : ""}R${whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${cents}`;
}

export function defaultMessage(contact: string, number: string, due: string, total: number, org: string) {
  const first = contact.split(/\s+/)[0] || "there";
  return `Hi ${first},\n\nPlease find invoice ${number} for ${money(total)} attached, due on ${due}.\n\nLet us know if you have any questions.\n\nKind regards,\n${org}`;
}
