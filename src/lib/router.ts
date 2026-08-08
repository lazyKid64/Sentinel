// ---------------------------------------------------------------------------
// lib/router.ts — Pure function, no I/O, no directives, safe anywhere.
//
// Selects the best provider from a classified list.  Has no knowledge of
// how classification was derived; it only reads the labels it is given.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Shared types (importable by both server and client code)
// ---------------------------------------------------------------------------

export type HealthStatus = "healthy" | "lagging" | "unhealthy";

/** A provider snapshot enriched with a health classification. */
export type ClassifiedProvider = {
  providerName: string;
  status: "ok" | "error" | "timeout";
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
   * True when ALL providers are unhealthy and we fell back to the
   * least-far-behind one.  The caller should surface this prominently.
   */
  degraded: boolean;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Pick the best provider from a classified list.
 *
 * 1. Filter out anything classified "unhealthy".
 * 2. Among the rest, return the one with lowest measured latency.
 * 3. If ALL are "unhealthy," return the least-far-behind one,
 *    explicitly marked `degraded: true` — never returns null/undefined.
 *
 * Pure function: no I/O, no side effects, deterministic for a given input.
 */
export function getBestProvider(
  providers: readonly ClassifiedProvider[],
): RouteSelection {
  // Simulated providers are for monitoring/demo only — never route through them.
  const realProviders = providers.filter(
    (p) => !p.providerName.includes("(simulated)"),
  );

  if (realProviders.length === 0) {
    throw new Error(
      "getBestProvider called with no real (non-simulated) providers — " +
        "at least one real provider must always be configured.",
    );
  }

  const usable = realProviders.filter((p) => p.health !== "unhealthy");

  if (usable.length > 0) {
    // Pick the fastest responding usable provider.
    const sorted = [...usable].sort((a, b) => a.latencyMs - b.latencyMs);
    return { provider: sorted[0], degraded: false };
  }

  // ALL real providers are unhealthy — degraded mode.
  // Pick the one that is least far behind the median.
  const sorted = [...realProviders].sort((a, b) => {
    const lagA = a.lagBlocks ?? Infinity;
    const lagB = b.lagBlocks ?? Infinity;
    return lagA - lagB;
  });

  return { provider: sorted[0], degraded: true };
}
