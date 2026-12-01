export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getHistory } from "@/lib/history";
import { HISTORY_RANGES, type HistoryRange } from "@/lib/historyTypes";

/**
 * GET /api/history?range=24h|7d|30d
 *
 * Provider uptime, p50/p95 latency and lag, a latency trend, the
 * filtering-relay share trend, and detected incidents over the range.
 */
export async function GET(request: Request) {
  const param = new URL(request.url).searchParams.get("range") ?? "24h";
  if (!HISTORY_RANGES.includes(param as HistoryRange)) {
    return NextResponse.json(
      { error: `range must be one of ${HISTORY_RANGES.join(", ")}` },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await getHistory(param as HistoryRange));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[history] failed:", msg);
    return NextResponse.json({ error: "History storage unavailable" }, { status: 503 });
  }
}
