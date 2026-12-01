// ---------------------------------------------------------------------------
// lib/health.ts — Pure health-classification rules, shared by the browser
// (live rolling window) and the server (incident detection over history).
// No I/O, no directives, safe anywhere.
// ---------------------------------------------------------------------------

/**
 * - healthy:   reachable and within LAG_THRESHOLD of the median.
 * - lagging:   reachable but more than LAG_THRESHOLD behind on the latest reading.
 * - unhealthy: more than LAG_THRESHOLD behind on CONSECUTIVE_THRESHOLD readings in a row.
 * - down:      the latest request errored or timed out.
 * - disabled:  not configured (e.g. API key missing); never queried.
 */
export type HealthStatus = "healthy" | "lagging" | "unhealthy" | "down" | "disabled";

export type ReadingStatus = "ok" | "error" | "timeout" | "disabled";

/** A reading is "lagging" when it is strictly more than this many blocks behind. */
export const LAG_THRESHOLD = 3;

/** Consecutive lagging readings before a provider is classified "unhealthy". */
export const CONSECUTIVE_THRESHOLD = 3;

export type Reading = { status: ReadingStatus; lagBlocks: number | null };

/** True when a reading counts against a provider (unreachable or too far behind). */
export function isBadReading(r: Reading): boolean {
  if (r.status === "disabled") return false;
  if (r.status !== "ok") return true;
  return r.lagBlocks !== null && r.lagBlocks > LAG_THRESHOLD;
}

/**
 * Classify a provider from its most recent readings, oldest first.
 * Only the last CONSECUTIVE_THRESHOLD readings matter.
 */
export function classify(readings: readonly Reading[]): HealthStatus {
  const latest = readings[readings.length - 1];
  if (!latest) return "healthy";
  if (latest.status === "disabled") return "disabled";
  if (latest.status !== "ok") return "down";

  const isLagging = (r: Reading) =>
    r.status === "ok" && r.lagBlocks !== null && r.lagBlocks > LAG_THRESHOLD;

  const recent = readings.slice(-CONSECUTIVE_THRESHOLD);
  if (recent.length >= CONSECUTIVE_THRESHOLD && recent.every(isLagging)) {
    return "unhealthy";
  }
  return isLagging(latest) ? "lagging" : "healthy";
}

/** Health states a request may be routed through. */
export function isRoutable(h: HealthStatus): boolean {
  return h === "healthy" || h === "lagging";
}
