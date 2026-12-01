// Always run the handler; the relay computation itself is memoised in
// lib/relays.ts so many browsers polling share one upstream round.
export const dynamic = "force-dynamic";

import { after, NextResponse } from "next/server";
import { computeRelayStatus } from "@/lib/relays";
import { persistRelays } from "@/lib/collector";

/**
 * GET /api/relay-status
 *
 * Samples every monitored MEV-Boost relay over a common recent slot window,
 * deduplicates blocks, and reports what share of ALL blocks in that window
 * reached the chain through a filtering (OFAC-compliant) relay.
 *
 * The browser only ever calls this route — relay URLs never appear in
 * client-visible code or network requests.
 */
export async function GET() {
  try {
    const computation = await computeRelayStatus();
    // Record for history once the response is sent (deduped per minute).
    after(() => persistRelays(computation));
    return NextResponse.json(computation.status);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[relay-status] unhandled error:", msg);
    return NextResponse.json(
      { error: msg, timestamp: Date.now(), relays: [] },
      { status: 500 },
    );
  }
}
