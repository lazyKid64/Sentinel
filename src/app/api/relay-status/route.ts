// Force the route handler to always execute (never serve a statically cached
// response).  This does NOT prevent fetch-level caching inside the handler —
// those are independent layers.  See the fetch() calls below for the
// per-request Data Cache revalidation.
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";

// ---------------------------------------------------------------------------
// Relay registry — authoritative list.  Do not invent additional URLs.
// ---------------------------------------------------------------------------

type RelayConfig = {
  name: string;
  url: string;
  /** Whether this relay is commonly labeled as OFAC-compliant (censoring). */
  compliant: boolean;
};

const RELAYS: readonly RelayConfig[] = [
  {
    name: "Flashbots",
    url: "https://boost-relay.flashbots.net/relay/v1/data/bidtraces/proposer_payload_delivered?limit=50",
    compliant: true,
  },
  {
    name: "Ultra Sound",
    url: "https://relay.ultrasound.money/relay/v1/data/bidtraces/proposer_payload_delivered?limit=50",
    compliant: false,
  },
  {
    name: "Agnostic",
    url: "https://agnostic-relay.net/relay/v1/data/bidtraces/proposer_payload_delivered?limit=50",
    compliant: false,
  },
];

// ---------------------------------------------------------------------------
// Types — field names verified live against all 3 relays.
// ---------------------------------------------------------------------------

/** A single bid-trace record from the relay Data API. */
type BidTrace = {
  slot: string;
  parent_hash: string;
  block_hash: string;
  builder_pubkey: string;
  proposer_pubkey: string;
  proposer_fee_recipient: string;
  gas_limit: string;
  gas_used: string;
  value: string;
  num_tx: string;
  block_number: string;
};

// ---------------------------------------------------------------------------
// Per-relay fetch
// ---------------------------------------------------------------------------

type RelayResult = {
  relayName: string;
  compliant: boolean;
  /** Number of bid-trace records returned. */
  deliveredCount: number;
  /** The unique slot numbers delivered by this relay. */
  slots: string[];
  error?: string;
};

async function fetchRelay(relay: RelayConfig): Promise<RelayResult> {
  try {
    // ⚠ CACHING NOTE:
    // `next: { revalidate: 15 }` enables Next.js's *fetch-level* Data Cache
    // so repeated invocations within 15 seconds reuse the cached response
    // instead of re-hitting the upstream relay API.
    //
    // IMPORTANT: This fetch-level Data Cache does NOT behave reliably under
    // `next dev` — the dev server handles revalidation differently than a
    // production build.  To test that this caching actually works, run:
    //   npx next build && npx next start
    // Do NOT waste time debugging "broken" caching under the dev server;
    // it's a known dev-mode artifact.
    const res = await fetch(relay.url, {
      next: { revalidate: 15 },
    });

    if (!res.ok) {
      return {
        relayName: relay.name,
        compliant: relay.compliant,
        deliveredCount: 0,
        slots: [],
        error: `HTTP ${res.status} ${res.statusText}`,
      };
    }

    const data: BidTrace[] = await res.json();

    if (!Array.isArray(data)) {
      return {
        relayName: relay.name,
        compliant: relay.compliant,
        deliveredCount: 0,
        slots: [],
        error: "Response is not an array",
      };
    }

    const slots = data.map((d) => d.slot);

    return {
      relayName: relay.name,
      compliant: relay.compliant,
      deliveredCount: data.length,
      slots,
    };
  } catch (err) {
    return {
      relayName: relay.name,
      compliant: relay.compliant,
      deliveredCount: 0,
      slots: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ---------------------------------------------------------------------------
// Response type
// ---------------------------------------------------------------------------

type RelayStatusResponse = {
  timestamp: number;
  /**
   * (blocks delivered by compliant-labeled relays) / (total unique slots
   * across all relays), as a percentage 0–100.
   *
   * Named "recentCompliantShare" — NOT "censoredPercentage" — because we
   * are sampling our relay list, not all of Ethereum.
   */
  recentCompliantShare: number;
  /** Total unique slots observed across all relays. */
  totalUniqueSlots: number;
  /** Unique slots delivered by at least one compliant relay. */
  compliantSlots: number;
  /** Unique slots delivered by only neutral (non-compliant) relays. */
  neutralOnlySlots: number;
  /** Per-relay breakdown. */
  relays: RelayResult[];
};

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

/**
 * GET /api/relay-status
 *
 * Fetches recent bid-trace data from each configured relay, deduplicates
 * slots, and computes the share delivered by OFAC-compliant relays.
 *
 * The browser only ever calls this route — relay URLs never appear in
 * client-visible code or network requests.
 */
export async function GET() {
  try {
    const timestamp = Date.now();

    // Fetch all relays in parallel — one failure doesn't crash the rest.
    const fetchStart = Date.now();
    const results = await Promise.all(RELAYS.map(fetchRelay));
    const fetchMs = Date.now() - fetchStart;
    console.log(`[relay-status] fetch phase took ${fetchMs}ms (>1s = cache miss, <100ms = cache hit)`);

    // Collect slots per compliance category.
    const compliantSlotSet = new Set<string>();
    const allSlotSet = new Set<string>();

    for (const r of results) {
      for (const slot of r.slots) {
        allSlotSet.add(slot);
        if (r.compliant) {
          compliantSlotSet.add(slot);
        }
      }
    }

    const totalUniqueSlots = allSlotSet.size;
    const compliantSlots = compliantSlotSet.size;
    const neutralOnlySlots = totalUniqueSlots - compliantSlots;

    const recentCompliantShare =
      totalUniqueSlots > 0
        ? Math.round((compliantSlots / totalUniqueSlots) * 10000) / 100
        : 0;

    const response: RelayStatusResponse = {
      timestamp,
      recentCompliantShare,
      totalUniqueSlots,
      compliantSlots,
      neutralOnlySlots,
      relays: results,
    };

    return NextResponse.json(response);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[relay-status] unhandled error:", msg);
    return NextResponse.json(
      { error: msg, timestamp: Date.now(), relays: [] },
      { status: 500 },
    );
  }
}
