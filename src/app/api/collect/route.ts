export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { collectNow } from "@/lib/collector";

/**
 * GET /api/collect — take fresh readings and store them for history.
 *
 * Meant for a scheduler (GitHub Actions, cron-job.org, Vercel Cron, …) so
 * history keeps filling when nobody has the dashboard open.
 *
 * Auth: send `Authorization: Bearer <CRON_SECRET>`.  Vercel Cron sends this
 * header automatically when CRON_SECRET is set.  Without CRON_SECRET the
 * endpoint only works in development, so it can't be used to make the
 * server hammer upstream RPCs and relays.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret) {
    if (request.headers.get("authorization") !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503 },
    );
  }

  try {
    return NextResponse.json(await collectNow());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[collect] failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
