// ---------------------------------------------------------------------------
// lib/router.ts — Pure function, no I/O, no directives, safe anywhere.
//
// Selects the best provider from a classified list.  Has no knowledge of
// how classification was derived; it only reads the labels it is given.
// ---------------------------------------------------------------------------

import { isRoutable, type HealthStatus } from "./health";

export type { HealthStatus } from "./health";

// ---------------------------------------------------------------------------
// Shared types (importable by both server and client code)
// ---------------------------------------------------------------------------

/** A provider snapshot enriched with a health classification. */
export type ClassifiedProvider = {
  providerName: string;
  kind: "http" | "simulated";
  status: "ok" | "error" | "timeout" | "disabled";
  blockNumber: string | null;
  lagBlocks: number | null;
  gasPrice: string | null;
  balance: string | null;
  latencyMs: number;
  health: HealthStatus;
  error?: string;
};

/** The result of getBestProvider(). */
export type RouteSelection = {
  /** The chosen provider. */
  provider: ClassifiedProvider;
  /**
   * True when no real provider is routable and we fell back to the
   * least-bad one.  The caller should surface this prominently.
   */
  degraded: boolean;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Pick the best provider from a classified list.
 *
 * 1. Ignore simulated and unconfigured providers.
 * 2. Among routable ones (healthy / lagging), return the lowest latency.
 * 3. Otherwise return the least-far-behind reachable one, marked
 *    `degraded: true` — never returns null/undefined.
 *
 * Pure function: no I/O, no side effects, deterministic for a given input.
 */
export function getBestProvider(
  providers: readonly ClassifiedProvider[],
): RouteSelection {
  // Simulated providers are for monitoring/demo only — never route through them.
  const realProviders = providers.filter(
    (p) => p.kind !== "simulated" && p.status !== "disabled",
  );

  if (realProviders.length === 0) {
    throw new Error(
      "getBestProvider called with no configured real providers — " +
        "at least one real provider must always be configured.",
    );
  }

  const usable = realProviders.filter((p) => isRoutable(p.health));

  if (usable.length > 0) {
    // Pick the fastest responding usable provider.
    const sorted = [...usable].sort((a, b) => a.latencyMs - b.latencyMs);
    return { provider: sorted[0], degraded: false };
  }

  // Nothing routable — degraded mode.  Prefer reachable providers, then the
  // one least far behind the median.
  const sorted = [...realProviders].sort((a, b) => {
    const reachA = a.status === "ok" ? 0 : 1;
    const reachB = b.status === "ok" ? 0 : 1;
    if (reachA !== reachB) return reachA - reachB;
    return (a.lagBlocks ?? Infinity) - (b.lagBlocks ?? Infinity);
  });

  return { provider: sorted[0], degraded: true };
}
