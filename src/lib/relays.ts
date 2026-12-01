import "server-only";

// ---------------------------------------------------------------------------
// lib/relays.ts — MEV-Boost relay sampling.
//
// Why a slot WINDOW instead of "the last N deliveries per relay":
// a busy relay's last 100 deliveries span ~20 minutes while a quiet relay's
// span several hours.  Mixing them over-weights quiet relays.  Instead we
// page each relay back until it covers the same recent slot range, and only
// count blocks inside the range every responding relay fully covers.
//
// Why count ALL blocks, not just relay-delivered ones:
// the window is bounded by execution block numbers, so every block in it is
// either delivered by a monitored relay or not (locally built, or via a relay
// we don't monitor).  That denominator is the real chain, not our sample.
// ---------------------------------------------------------------------------

import type {
  BuilderResultWire,
  RelayResultWire,
  RelayStatusWire,
} from "./relayTypes";
import { getBuilderLabels } from "./store";

// ---------------------------------------------------------------------------
// Relay registry — every endpoint verified live against the Data API.
// `filtering` = the relay censors OFAC-sanctioned transactions.
// titanrelay.xyz is an alias of Titan Global and is deliberately not listed.
// ---------------------------------------------------------------------------

type RelayConfig = { name: string; host: string; filtering: boolean };

export const RELAYS: readonly RelayConfig[] = [
  { name: "Flashbots", host: "https://boost-relay.flashbots.net", filtering: true },
  { name: "Ultra Sound", host: "https://relay.ultrasound.money", filtering: false },
  { name: "Ultra Sound Filtered", host: "https://relay-filtered.ultrasound.money", filtering: true },
  { name: "Agnostic", host: "https://agnostic-relay.net", filtering: false },
  { name: "Aestus", host: "https://mainnet.aestus.live", filtering: false },
  { name: "Titan Global", host: "https://global.titanrelay.xyz", filtering: false },
  { name: "Titan Regional", host: "https://regional.titanrelay.xyz", filtering: true },
  { name: "bloXroute Max Profit", host: "https://bloxroute.max-profit.blxrbdn.com", filtering: false },
  { name: "bloXroute Regulated", host: "https://bloxroute.regulated.blxrbdn.com", filtering: true },
];

/** bloXroute rejects limit > 100, so use 100 everywhere. */
const PAGE_LIMIT = 100;
/** Target window: 300 slots ≈ 1 hour. */
export const WINDOW_SLOTS = 300;
/** Safety cap on pagination per relay per round. */
const MAX_PAGES = 4;
const FETCH_TIMEOUT_MS = 8_000;
/** Reuse a computed result for this long (many browsers poll every 8 s). */
const MEMO_MS = 15_000;
const TOP_BUILDERS = 12;

/** One record from /relay/v1/data/bidtraces/proposer_payload_delivered. */
type BidTrace = {
  slot: string;
  block_hash: string;
  builder_pubkey: string;
  block_number: string;
};

type RelayFetch = {
  relay: RelayConfig;
  traces: BidTrace[];
  pages: number;
  /** Oldest slot this relay's data is complete back to (-Infinity = all of it). */
  coveredFrom: number;
  newest: number;
  error?: string;
};

async function fetchPage(relay: RelayConfig, cursor?: number): Promise<BidTrace[]> {
  const url = new URL("/relay/v1/data/bidtraces/proposer_payload_delivered", relay.host);
  url.searchParams.set("limit", String(PAGE_LIMIT));
  if (cursor !== undefined) url.searchParams.set("cursor", String(cursor));

  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
  const data: unknown = await res.json();
  if (!Array.isArray(data)) throw new Error("Response is not an array");
  return data as BidTrace[];
}

function describe(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError") return "timed out";
    return err.message;
  }
  return String(err);
}

/** First page for every relay, in parallel. */
async function fetchFirstPages(): Promise<RelayFetch[]> {
  return Promise.all(
    RELAYS.map(async (relay): Promise<RelayFetch> => {
      try {
        const traces = await fetchPage(relay);
        const slots = traces.map((t) => Number(t.slot));
        return {
          relay,
          traces,
          pages: 1,
          coveredFrom: traces.length < PAGE_LIMIT ? -Infinity : Math.min(...slots),
          newest: slots.length ? Math.max(...slots) : -Infinity,
        };
      } catch (err) {
        return { relay, traces: [], pages: 0, coveredFrom: Infinity, newest: -Infinity, error: describe(err) };
      }
    }),
  );
}

/** Page further back until the relay covers `targetSlot`. */
async function extendBack(f: RelayFetch, targetSlot: number): Promise<RelayFetch> {
  let { traces, pages, coveredFrom } = f;
  try {
    while (coveredFrom > targetSlot && pages < MAX_PAGES) {
      const page = await fetchPage(f.relay, coveredFrom - 1);
      pages += 1;
      traces = traces.concat(page);
      coveredFrom =
        page.length < PAGE_LIMIT
          ? -Infinity
          : Math.min(coveredFrom, ...page.map((t) => Number(t.slot)));
    }
    return { ...f, traces, pages, coveredFrom };
  } catch (err) {
    // Keep what we have; the window shrinks to what this relay covers.
    return { ...f, traces, pages, coveredFrom, error: `partial: ${describe(err)}` };
  }
}

const shortKey = (k: string) => `${k.slice(0, 8)}…${k.slice(-4)}`;

type Block = {
  slot: number;
  blockNumber: number;
  hash: string;
  builder: string;
  relays: Set<string>;
};

/**
 * Internal result: the wire payload plus one sample block per builder
 * pubkey, so the collector can resolve builder names from extraData.
 */
export type RelayComputation = {
  status: RelayStatusWire;
  builderSamples: { pubkey: string; blockNumber: number }[];
};

async function compute(): Promise<RelayComputation> {
  const timestamp = Date.now();

  // 1. First page everywhere, then page back to a common window.
  const first = await fetchFirstPages();
  const responding = first.filter((f) => f.traces.length > 0);
  const head = Math.max(...responding.map((f) => f.newest));
  const target = head - WINDOW_SLOTS + 1;
  const fetched = await Promise.all(
    first.map((f) => (f.traces.length > 0 ? extendBack(f, target) : f)),
  );

  const ok = fetched.filter((f) => f.traces.length > 0);
  const filteringByName = new Map(RELAYS.map((r) => [r.name, r.filtering]));

  const empty = (): RelayComputation => ({
    status: {
      timestamp,
      window: null,
      totalBlocks: 0,
      filteringOnly: 0,
      neutralOnly: 0,
      both: 0,
      notViaMonitored: 0,
      filteringShare: 0,
      relays: fetched.map((f) => ({
        relayName: f.relay.name,
        filtering: f.relay.filtering,
        delivered: 0,
        exclusive: 0,
        pages: f.pages,
        error: f.error ?? (f.traces.length === 0 ? "no data" : undefined),
      })),
      builders: [],
    },
    builderSamples: [],
  });

  if (ok.length === 0 || !Number.isFinite(head)) return empty();

  // 2. Window = slots every responding relay fully covers.
  const startSlot = Math.max(target, ...ok.map((f) => f.coveredFrom));
  const endSlot = head;

  // 3. One entry per execution block.  If two slots claim the same block
  //    number, the earlier slot was missed (payload delivered, block never
  //    published) — keep the later one.
  const blocks = new Map<number, Block>();
  for (const f of ok) {
    for (const t of f.traces) {
      const slot = Number(t.slot);
      if (slot < startSlot || slot > endSlot) continue;
      const blockNumber = Number(t.block_number);
      const existing = blocks.get(blockNumber);
      if (!existing || slot > existing.slot) {
        blocks.set(blockNumber, {
          slot,
          blockNumber,
          hash: t.block_hash,
          builder: t.builder_pubkey,
          relays: new Set([f.relay.name]),
        });
      } else if (slot === existing.slot) {
        existing.relays.add(f.relay.name);
      }
    }
  }

  if (blocks.size === 0) return empty();

  const numbers = [...blocks.keys()];
  const startBlock = Math.min(...numbers);
  const endBlock = Math.max(...numbers);
  const totalBlocks = endBlock - startBlock + 1;

  // 4. Classify each relay-delivered block.
  let filteringOnly = 0;
  let neutralOnly = 0;
  let both = 0;
  const delivered = new Map<string, number>();
  const exclusive = new Map<string, number>();
  const byBuilder = new Map<string, { blocks: number; viaFiltering: number; sample: number }>();

  for (const b of blocks.values()) {
    const kinds = [...b.relays].map((n) => filteringByName.get(n) ?? false);
    const anyFiltering = kinds.some(Boolean);
    const anyNeutral = kinds.some((k) => !k);
    if (anyFiltering && anyNeutral) both++;
    else if (anyFiltering) filteringOnly++;
    else neutralOnly++;

    for (const n of b.relays) {
      delivered.set(n, (delivered.get(n) ?? 0) + 1);
      if (b.relays.size === 1) exclusive.set(n, (exclusive.get(n) ?? 0) + 1);
    }

    const agg = byBuilder.get(b.builder) ?? { blocks: 0, viaFiltering: 0, sample: b.blockNumber };
    agg.blocks++;
    if (anyFiltering) agg.viaFiltering++;
    agg.sample = Math.max(agg.sample, b.blockNumber);
    byBuilder.set(b.builder, agg);
  }

  const relayBlocks = blocks.size;
  const notViaMonitored = totalBlocks - relayBlocks;
  const filteringShare =
    Math.round(((filteringOnly + both) / totalBlocks) * 10_000) / 100;

  // 5. Builders, grouped by resolved name where we have one.
  const labels = await getBuilderLabels([...byBuilder.keys()]);
  const grouped = new Map<string, BuilderResultWire>();
  for (const [pubkey, agg] of byBuilder) {
    const label = labels.get(pubkey);
    const name = label || shortKey(pubkey);
    const g = grouped.get(name) ?? {
      builder: name,
      labeled: Boolean(label),
      pubkeys: 0,
      blocks: 0,
      viaFiltering: 0,
    };
    g.pubkeys++;
    g.blocks += agg.blocks;
    g.viaFiltering += agg.viaFiltering;
    grouped.set(name, g);
  }
  const builders = [...grouped.values()]
    .sort((a, b) => b.blocks - a.blocks)
    .slice(0, TOP_BUILDERS);

  const relays: RelayResultWire[] = fetched.map((f) => ({
    relayName: f.relay.name,
    filtering: f.relay.filtering,
    delivered: delivered.get(f.relay.name) ?? 0,
    exclusive: exclusive.get(f.relay.name) ?? 0,
    pages: f.pages,
    error: f.error ?? (f.traces.length === 0 ? "no data" : undefined),
  }));

  return {
    status: {
      timestamp,
      window: { startSlot, endSlot, startBlock, endBlock },
      totalBlocks,
      filteringOnly,
      neutralOnly,
      both,
      notViaMonitored,
      filteringShare,
      relays,
      builders,
    },
    builderSamples: [...byBuilder.entries()]
      .filter(([pubkey]) => !labels.has(pubkey))
      .map(([pubkey, agg]) => ({ pubkey, blockNumber: agg.sample })),
  };
}

// ---------------------------------------------------------------------------
// Public API — memoised so concurrent polls share one upstream round.
// ---------------------------------------------------------------------------

let memo: { at: number; promise: Promise<RelayComputation> } | null = null;

export function computeRelayStatus(): Promise<RelayComputation> {
  const now = Date.now();
  if (memo && now - memo.at < MEMO_MS) return memo.promise;
  const promise = compute();
  memo = { at: now, promise };
  // Don't cache failures.
  promise.catch(() => {
    if (memo?.promise === promise) memo = null;
  });
  return promise;
}
