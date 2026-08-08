import "server-only";

// ---------------------------------------------------------------------------
// lib/simulatedNode.ts — Deterministic, STATELESS simulated Ethereum node.
//
// Pure math on Date.now() — zero stored variables between invocations.
// Takes the real chain tip as an explicit input parameter so it never
// fetches anything of its own.
// ---------------------------------------------------------------------------

/** Full cycle length in milliseconds (30 s healthy + 30 s stall). */
export const CYCLE_MS = 60_000;

/** First half of the cycle: node mirrors the real tip (healthy). */
export const HALF_CYCLE_MS = 30_000;

/**
 * Simulated block time for the stall-phase math.  Set to 3000ms (not
 * Ethereum's real ~12000ms) so the stall depth reaches 10+ blocks within
 * the 30s stall window — well above the lagBlocks > 3 classification
 * threshold.  The stall phase where lag > 3 lasts 21s, which comfortably
 * fits 3 consecutive 8s polls (minimum 16s) needed to trigger "unhealthy".
 */
export const AVG_BLOCK_TIME_MS = 3_000;

export type SimulatedReading = {
  blockNumber: number;
};

/**
 * Compute a simulated block number based purely on the current time and the
 * real chain tip.
 *
 * - First 20 s of each 40 s cycle:  returns `realTipBlockNumber` (healthy).
 * - Last 20 s of each 40 s cycle:   falls increasingly behind the real tip,
 *   losing one block per ~12 s of stall phase elapsed.
 *
 * Every call recomputes from scratch using `Date.now()` and the provided
 * `realTipBlockNumber` — nothing is stored between invocations.
 */
export function getSimulatedReading(
  realTipBlockNumber: number,
): SimulatedReading {
  const elapsedInCycle = Date.now() % CYCLE_MS;

  if (elapsedInCycle < HALF_CYCLE_MS) {
    // Healthy phase — mirrors the real tip.
    return { blockNumber: realTipBlockNumber };
  }

  // Stall phase — falls increasingly behind.
  const elapsedInStallPhase = elapsedInCycle - HALF_CYCLE_MS;
  const stallDepth = Math.floor(elapsedInStallPhase / AVG_BLOCK_TIME_MS) + 1;

  return { blockNumber: realTipBlockNumber - stallDepth };
}
