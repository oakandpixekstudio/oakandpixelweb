import { money, totals, type PdfItem } from "./invoice-math";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * Draws an invoice as an A4 PDF. Pure: give it the data, get bytes back. The standard PDF fonts only
 * cover Western European text, so anything outside that is shown as "?" instead of failing the download.
 */

export type InvoicePdfData = {
  number: string; status: string; issueDate: string; dueDate: string; taxRate: number; paid: number; items: PdfItem[];
  service?: string;
  client: { name: string; contact?: string; email?: string; phone?: string };
  org: { name: string; address?: string; email?: string; phone?: string; vat?: string; registration?: string };
  banking: { holder?: string; bank?: string; account?: string; branch?: string; accountType?: string; reference?: string };
  footer?: string;
};

const INK = rgb(0.1, 0.12, 0.13), MUTED = rgb(0.42, 0.46, 0.48), LINE = rgb(0.86, 0.88, 0.88), GREEN = rgb(0.04, 0.55, 0.32);
const W = 595.28, H = 841.89, M = 48;

const safe = (font: PDFFont, text: string) => [...text.replace(/\s+/g, " ")].map(ch => { try { font.encodeText(ch); return ch; } catch { return "?"; } }).join("");

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of safe(font, paragraph).split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) line = next; else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

/** The studio mark (the same four squares as the app's sidebar), drawn as vectors so it is sharp at any size. `top` is the y of its top edge. */
function drawMark(page: PDFPage, x: number, top: number, size: number) {
  const k = size / 28, box = (bx: number, by: number, bw: number, color: ReturnType<typeof rgb>) => page.drawRectangle({ x: x + bx * k, y: top - (by + bw) * k, width: bw * k, height: bw * k, color });
  const ink = rgb(0.1, 0.1, 0.09);
  box(1, 1, 11, ink); box(16, 1, 11, rgb(0.102, 0.361, 0.227)); box(1, 16, 11, rgb(0.84, 0.84, 0.83)); box(16, 16, 11, ink);
  box(5, 5, 3, rgb(0.55, 0.55, 0.54)); box(20, 20, 3, rgb(0.1, 0.31, 0.2));
}

export async function buildInvoicePdf(data: InvoicePdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Invoice ${data.number}`); doc.setAuthor(data.org.name); doc.setCreator("Oak & Pixel Workspace");
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;

  const text = (t: string, x: number, size = 10, font = regular, color = INK, align: "left" | "right" = "left") => {
    const s = safe(font, t), width = font.widthOfTextAtSize(s, size);
    page.drawText(s, { x: align === "right" ? x - width : x, y, size, font, color });
  };
  const rule = (at = y, color = LINE) => page.drawLine({ start: { x: M, y: at }, end: { x: W - M, y: at }, thickness: 0.7, color });
  const paragraph = (t: string, x: number, width: number, size = 10, font = regular, color = INK, leading = 14) => {
    for (const line of wrap(font, t, size, width)) { text(line, x, size, font, color); y -= leading; }
  };
  const newPage = () => { page = doc.addPage([W, H]); y = H - M; };
  const need = (space: number) => { if (y - space < M + 30) newPage(); };

  // Header: the Oak & Pixel mark and name on the left, the invoice's identity on the right
  const logo = 36;
  drawMark(page, M, y + 6, logo);
  page.drawText("Oak & Pixel", { x: M + logo + 12, y: y - 14, size: 17, font: bold, color: INK });
  text("INVOICE", W - M, 20, bold, GREEN, "right");
  y -= 22; text(data.number, W - M, 12, bold, INK, "right");
  y -= 15; text(data.status, W - M, 10, regular, MUTED, "right");
  y -= 24; rule(); y -= 22;

  // From / Bill to
  const colTop = y, right = M + 280;
  text("FROM", M, 8, bold, MUTED); y -= 14;
  text(data.org.name, M, 11, bold); y -= 15;
  const fromLines = [data.org.address, data.org.email, data.org.phone, data.org.vat ? `VAT no. ${data.org.vat}` : "", data.org.registration ? `Reg. ${data.org.registration}` : ""].filter(Boolean) as string[];
  for (const l of fromLines) for (const line of wrap(regular, l, 9.5, 230)) { text(line, M, 9.5, regular, MUTED); y -= 13; }
  const leftEnd = y;
  y = colTop;
  text("BILL TO", right, 8, bold, MUTED); y -= 14;
  text(data.client.name, right, 11, bold); y -= 15;
  for (const l of [data.client.contact, data.client.email, data.client.phone].filter(Boolean) as string[]) { text(l, right, 9.5, regular, MUTED); y -= 13; }
  y = Math.min(y, leftEnd) - 8;

  // Dates
  rule(); y -= 18;
  const dates: [string, string][] = [["Issued", data.issueDate], ["Due", data.dueDate], ...(data.service ? [["Service", data.service] as [string, string]] : [])];
  dates.forEach(([label, value], i) => { const x = M + i * 160; text(label.toUpperCase(), x, 8, bold, MUTED); y -= 13; text(value, x, 10.5, regular); y += 13; });
  y -= 34; rule(); y -= 8;

  // Items
  const colQty = 360, colUnit = 450, colAmount = W - M;
  const header = () => { y -= 14; text("DESCRIPTION", M, 8, bold, MUTED); text("QTY", colQty, 8, bold, MUTED, "right"); text("UNIT PRICE", colUnit, 8, bold, MUTED, "right"); text("AMOUNT", colAmount, 8, bold, MUTED, "right"); y -= 10; rule(); y -= 6; };
  header();
  for (const item of data.items) {
    const lines = wrap(regular, item.description || "—", 10, colQty - M - 40);
    if (y - lines.length * 14 - 16 < M + 30) { newPage(); header(); }
    y -= 14;
    const top = y;
    text(String(item.quantity), colQty, 10, regular, INK, "right");
    text(money(item.unitPrice), colUnit, 10, regular, INK, "right");
    text(money(item.quantity * item.unitPrice), colAmount, 10, regular, INK, "right");
    y = top;
    for (const line of lines) { text(line, M, 10); y -= 14; }
    y += 14 - 4; rule(y - 2); y -= 2;
  }

  // Totals
  const t = totals(data.items, data.taxRate, data.paid);
  need(110); y -= 22;
  const row = (label: string, value: string, strong = false, color = INK) => { text(label, 380, strong ? 11 : 10, strong ? bold : regular, strong ? INK : MUTED); text(value, colAmount, strong ? 12 : 10, strong ? bold : regular, color, "right"); y -= strong ? 20 : 16; };
  row("Subtotal", money(t.subtotal));
  row(`VAT (${data.taxRate}%)`, money(t.vat));
  page.drawLine({ start: { x: 380, y: y + 8 }, end: { x: colAmount, y: y + 8 }, thickness: 0.7, color: LINE });
  row("Total", money(t.total), true);
  if (t.paid > 0) row("Paid", `-${money(t.paid)}`);
  row("Balance due", money(t.balance), true, t.balance > 0 ? GREEN : INK);

  // Payment details
  const b = data.banking;
  const bankLines = [["Account holder", b.holder], ["Bank", b.bank], ["Account number", b.account], ["Branch code", b.branch], ["Account type", b.accountType], ["Payment reference", b.reference === "Invoice number" || !b.reference ? data.number : b.reference]].filter(([, v]) => v) as [string, string][];
  if (bankLines.length > 1) {
    need(30 + bankLines.length * 15); y -= 14; rule(); y -= 18;
    text("PAYMENT DETAILS", M, 8, bold, MUTED); y -= 16;
    for (const [label, value] of bankLines) { text(label, M, 9.5, regular, MUTED); text(value, M + 120, 9.5, regular); y -= 14; }
  }
  if (data.footer) { need(50); y -= 14; paragraph(data.footer, M, W - 2 * M, 9, regular, MUTED, 12); }

  return doc.save();
}
