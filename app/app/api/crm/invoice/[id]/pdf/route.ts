import { NextResponse } from "next/server";
import { NotConfiguredError } from "@/_lib/crm-db";
import { loadInvoiceBundle } from "@/_lib/crm-invoice";
import { buildInvoicePdf } from "@/_lib/invoice-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The invoice as a PDF download. Behind the password gate like every /api/crm route. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const bundle = await loadInvoiceBundle((await params).id);
    if (!bundle) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    const pdf = await buildInvoicePdf(bundle.pdf);
    return new NextResponse(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${bundle.pdf.number}.pdf"`, "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof NotConfiguredError) return NextResponse.json({ error: "backend-not-configured" }, { status: 503 });
    console.error("[crm] invoice pdf", error);
    return NextResponse.json({ error: "The PDF could not be created." }, { status: 500 });
  }
}
