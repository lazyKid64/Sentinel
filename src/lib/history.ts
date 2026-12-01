import "server-only";

// ---------------------------------------------------------------------------
// lib/history.ts — Aggregations over stored samples.
// The "bad sample" rule matches lib/health.ts: unreachable, or more than
// LAG_THRESHOLD blocks behind.  An incident is CONSECUTIVE_THRESHOLD or more
// bad samples in a row for one provider.
// ---------------------------------------------------------------------------

import { CONSECUTIVE_THRESHOLD, LAG_THRESHOLD } from "./health";
import type {
  HistoryRange,
  HistoryResponse,
  Incident,
  LatencyPoint,
  ProviderHistory,
  RelayPoint,
} from "./historyTypes";
import { getDb } from "./store";

const RANGE_MS: Record<HistoryRange, number> = {
  "24h": 24 * 3600_000,
  "7d": 7 * 24 * 3600_000,
  "30d": 30 * 24 * 3600_000,
};

const BUCKET_SECONDS: Record<HistoryRange, number> = {
  "24h": 15 * 60,
  "7d": 3600,
  "30d": 6 * 3600,
};

const num = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);
const ms = (v: unknown): number => new Date(v as string | Date).getTime();
const round = (v: number | null, digits = 0) =>
  v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits;

const BAD = `(status <> 'ok' OR COALESCE(lag_blocks, 0) > ${LAG_THRESHOLD})`;
const BUCKET = `to_timestamp(floor(extract(epoch FROM minute)::double precision / $2::double precision) * $2::double precision)`;

export async function getHistory(range: HistoryRange): Promise<HistoryResponse> {
  const db = await getDb();
  const to = Date.now();
  const from = to - RANGE_MS[range];
  const fromIso = new Date(from).toISOString();
  const bucket = BUCKET_SECONDS[range];

  const [providerRows, latencyRows, relayRows, relaySummaryRows, incidentRows] =
    await Promise.all([
      db.query(
        `SELECT provider,
                count(*) AS samples,
                avg(CASE WHEN ${BAD} THEN 0.0 ELSE 1.0 END) AS uptime,
                avg(CASE WHEN status = 'ok' THEN 1.0 ELSE 0.0 END) AS reachable,
                percentile_cont(0.5)  WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE status = 'ok') AS p50,
                percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE status = 'ok') AS p95,
                avg(lag_blocks) FILTER (WHERE status = 'ok') AS avg_lag,
                max(lag_blocks) AS max_lag,
                max(minute) AS last_seen
           FROM rpc_samples
          WHERE minute >= $1::timestamptz
          GROUP BY provider
          ORDER BY provider`,
        [fromIso],
      ),
      db.query(
        `SELECT ${BUCKET} AS t, provider,
                avg(latency_ms) FILTER (WHERE status = 'ok') AS latency
           FROM rpc_samples
          WHERE minute >= $1::timestamptz
          GROUP BY 1, 2
          ORDER BY 1`,
        [fromIso, bucket],
      ),
      db.query(
        `SELECT ${BUCKET} AS t,
                avg(filtering_share) AS filtering_share,
                avg(100.0 * not_via_monitored / NULLIF(total_blocks, 0)) AS not_via_share,
                count(*) AS samples
           FROM relay_samples
          WHERE minute >= $1::timestamptz
          GROUP BY 1
          ORDER BY 1`,
        [fromIso, bucket],
      ),
      db.query(
        `SELECT count(*) AS samples, avg(filtering_share) AS avg,
                min(filtering_share) AS min, max(filtering_share) AS max
           FROM relay_samples
          WHERE minute >= $1::timestamptz`,
        [fromIso],
      ),
      // Gaps-and-islands: consecutive bad samples share (rn - bad_rn).
      db.query(
        `WITH s AS (
           SELECT provider, minute, status, lag_blocks, ${BAD} AS bad,
                  row_number() OVER (PARTITION BY provider ORDER BY minute) AS rn,
                  max(minute) OVER (PARTITION BY provider) AS latest
             FROM rpc_samples
            WHERE minute >= $1::timestamptz
         ), b AS (
           SELECT *, rn - row_number() OVER (PARTITION BY provider ORDER BY minute) AS grp
             FROM s WHERE bad
         )
         SELECT provider, min(minute) AS start, max(minute) AS finish,
                count(*) AS samples, max(lag_blocks) AS max_lag,
                bool_or(status <> 'ok') AS had_errors,
                bool_or(minute = latest) AS ongoing
           FROM b
          GROUP BY provider, grp
         HAVING count(*) >= $2::integer
          ORDER BY start DESC
          LIMIT 50`,
        [fromIso, CONSECUTIVE_THRESHOLD],
      ),
    ]);

  const providers: ProviderHistory[] = providerRows.map((r) => ({
    provider: String(r.provider),
    samples: Number(r.samples),
    uptimePct: round(Number(r.uptime) * 100, 2) ?? 0,
    reachablePct: round(Number(r.reachable) * 100, 2) ?? 0,
    p50LatencyMs: round(num(r.p50)),
    p95LatencyMs: round(num(r.p95)),
    avgLagBlocks: round(num(r.avg_lag), 2),
    maxLagBlocks: num(r.max_lag),
    lastSeen: ms(r.last_seen),
  }));

  // Pivot latency rows into one chart point per bucket.
  const points = new Map<number, LatencyPoint>();
  for (const r of latencyRows) {
    const t = ms(r.t);
    const p = points.get(t) ?? ({ t } as LatencyPoint);
    p[String(r.provider)] = round(num(r.latency));
    points.set(t, p);
  }

  const relay: RelayPoint[] = relayRows.map((r) => ({
    t: ms(r.t),
    filteringShare: round(Number(r.filtering_share), 2) ?? 0,
    notViaMonitoredShare: round(Number(r.not_via_share), 2) ?? 0,
    samples: Number(r.samples),
  }));

  const summary = relaySummaryRows[0];
  const relaySamples = Number(summary?.samples ?? 0);

  const incidents: Incident[] = incidentRows.map((r) => ({
    provider: String(r.provider),
    kind: r.had_errors ? "down" : "lagging",
    start: ms(r.start),
    end: ms(r.finish),
    samples: Number(r.samples),
    maxLagBlocks: num(r.max_lag),
    ongoing: Boolean(r.ongoing),
  }));

  return {
    range,
    from,
    to,
    bucketSeconds: bucket,
    storage: db.kind,
    rpcSamples: providers.reduce((n, p) => n + p.samples, 0),
    relaySamples,
    providers,
    latency: [...points.values()].sort((a, b) => a.t - b.t),
    relay,
    relaySummary:
      relaySamples > 0
        ? {
            avg: round(Number(summary.avg), 2) ?? 0,
            min: round(Number(summary.min), 2) ?? 0,
            max: round(Number(summary.max), 2) ?? 0,
          }
        : null,
    incidents,
  };
}
