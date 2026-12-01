// ---------------------------------------------------------------------------
// lib/historyTypes.ts — Wire format of GET /api/history.
// Types only; safe to import from client and server code.
// ---------------------------------------------------------------------------

export const HISTORY_RANGES = ["24h", "7d", "30d"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

export type ProviderHistory = {
  provider: string;
  samples: number;
  /** % of samples reachable AND within the lag threshold. */
  uptimePct: number;
  /** % of samples that answered at all. */
  reachablePct: number;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  avgLagBlocks: number | null;
  maxLagBlocks: number | null;
  lastSeen: number;
};

export type Incident = {
  provider: string;
  /** "down" if any sample in the run failed outright, else "lagging". */
  kind: "down" | "lagging";
  start: number;
  end: number;
  samples: number;
  maxLagBlocks: number | null;
  /** The run includes the provider's most recent sample. */
  ongoing: boolean;
};

/** One chart point: `t` plus a latency value per provider name. */
export type LatencyPoint = { t: number } & Record<string, number | null>;

export type RelayPoint = {
  t: number;
  filteringShare: number;
  notViaMonitoredShare: number;
  samples: number;
};

export type HistoryResponse = {
  range: HistoryRange;
  from: number;
  to: number;
  bucketSeconds: number;
  storage: "postgres" | "pglite";
  rpcSamples: number;
  relaySamples: number;
  providers: ProviderHistory[];
  latency: LatencyPoint[];
  relay: RelayPoint[];
  relaySummary: { avg: number; min: number; max: number } | null;
  incidents: Incident[];
};
