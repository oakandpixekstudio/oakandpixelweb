import { NextResponse } from "next/server";
import { DbError, NotConfiguredError } from "./crm-db";

/** Run a handler and turn failures into JSON the browser can act on. Database details stay in the server log. */
export async function respond(handler: () => Promise<unknown>): Promise<NextResponse> {
  try {
    return NextResponse.json((await handler()) ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof NotConfiguredError) return NextResponse.json({ error: "backend-not-configured" }, { status: 503 });
    if (error instanceof DbError) {
      console.error("[crm]", error.status, error.message);
      const status = error.status === 404 ? 404 : error.status === 409 || error.status === 23503 ? 409 : error.status >= 400 && error.status < 500 ? 422 : 502;
      return NextResponse.json({ error: "The request could not be completed.", detail: error.message }, { status });
    }
    console.error("[crm]", error);
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
export const badRequest = (message: string) => NextResponse.json({ error: message }, { status: 400 });
