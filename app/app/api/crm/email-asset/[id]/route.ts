import { NextResponse } from "next/server";
import { DbError, NotConfiguredError } from "@/_lib/crm-db";
import { loadAsset } from "@/_lib/crm-assets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A picture or attachment from a received email. Behind the password gate like every other CRM route.
 * Safe picture types show inline; everything else downloads, and nothing is ever run as a page.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const asset = await loadAsset((await params).id);
    const download = new URL(request.url).searchParams.has("download") || !asset.inline;
    return new Response(asset.body, { headers: {
      "Content-Type": asset.type,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(asset.name)}`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    } });
  } catch (error) {
    if (error instanceof NotConfiguredError) return NextResponse.json({ error: "backend-not-configured" }, { status: 503 });
    if (error instanceof DbError && error.status === 404) return NextResponse.json({ error: "Not found." }, { status: 404 });
    console.error("[crm] email asset", error);
    return NextResponse.json({ error: "Could not load the file." }, { status: 502 });
  }
}
