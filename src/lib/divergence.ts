import "server-only";

import { createPublicClient, http } from "viem";
import { mainnet } from "viem/chains";
import {
  type ProviderConfig,
  type HttpProviderConfig,
  PROVIDERS,
  assertNever,
} from "./providers";
import { getSimulatedReading } from "./simulatedNode";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Beacon Deposit Contract — well-known, high-balance address used for
 * cross-provider balance comparison.  Informational only; never a pass/fail.
 */
const BALANCE_CHECK_ADDRESS =
  "0x00000000219ab540356cBB839Cbe05303d7705Fa" as const;

/** Per-provider timeout in milliseconds. */
const PER_PROVIDER_TIMEOUT_MS = 5_000;

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export type ProviderStatus = "ok" | "error" | "timeout" | "disabled";

/** One provider's point-in-time reading. */
export type ProviderSnapshot = {
  providerName: string;
  /** "simulated" providers are demo-only and never routed through or stored. */
  kind: ProviderConfig["kind"];
  status: ProviderStatus;
  /** Block number reported by this provider, or null on error/timeout. */
  blockNumber: bigint | null;
  /**
   * median(okBlocks) − this provider's block.  Positive = behind median.
   * null when no median could be computed or this provider errored.
   *
   * This is a RAW number — no classification (healthy/lagging/unhealthy)
   * is applied here.  Classification requires multi-snapshot history,
   * which this stateless function cannot hold.
   */
  lagBlocks: number | null;
  /** Gas price in wei — informational only, never a pass/fail signal. */
  gasPrice: bigint | null;
  /** Balance of the Beacon Deposit Contract in wei — informational only. */
  balance: bigint | null;
  /** Wall-clock milliseconds for this provider's response. */
  latencyMs: number;
  /** Human-readable error message when status is "error", "timeout" or "disabled". */
  error?: string;
};

/** The complete result of one checkAllProviders() call. */
export type DivergenceSnapshot = {
  /** Unix epoch milliseconds when this snapshot was initiated. */
  timestamp: number;
  /** Median block number across all "ok" providers; null if none succeeded. */
  medianBlock: bigint | null;
  /** Per-provider results (one entry per configured provider). */
  providers: ProviderSnapshot[];
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Compute the median of a non-empty array of bigints.
 * Returns null for an empty array.
 */
function computeMedianBigInt(values: bigint[]): bigint | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2n;
  }
  return sorted[mid];
}

// ---------------------------------------------------------------------------
// Per-provider fetch
// ---------------------------------------------------------------------------

/**
 * Fetch block number, gas price, and deposit-contract balance from a single
 * HTTP RPC provider.  Uses AbortController for a hard 5 s timeout.
 */
async function fetchHttpProvider(
  provider: HttpProviderConfig & { url: string },
): Promise<ProviderSnapshot> {
  const start = Date.now();
  let timedOut = false;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PER_PROVIDER_TIMEOUT_MS);

  try {
    const client = createPublicClient({
      chain: mainnet,
      transport: http(provider.url, {
        fetchOptions: { signal: controller.signal },
        timeout: PER_PROVIDER_TIMEOUT_MS,
      }),
    });

    const [blockNumber, gasPrice, balance] = await Promise.all([
      client.getBlockNumber(),
      client.getGasPrice(),
      client.getBalance({ address: BALANCE_CHECK_ADDRESS }),
    ]);

    return {
      providerName: provider.name,
      kind: "http",
      status: "ok",
      blockNumber,
      lagBlocks: null, // filled in after median is computed
      gasPrice,
      balance,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      providerName: provider.name,
      kind: "http",
      status: timedOut ? "timeout" : "error",
      blockNumber: null,
      lagBlocks: null,
      gasPrice: null,
      balance: null,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Dispatch a single provider via exhaustive switch on `kind`.
 * Adding a new `kind` variant to ProviderConfig without handling it here
 * will produce a TypeScript compile error in the default branch.
 *
 * For "simulated" providers, `realTipBlockNumber` is the median block from
 * the real HTTP providers in this same snapshot — passed explicitly to keep
 * the function stateless.
 */
function fetchSingleProvider(
  provider: ProviderConfig,
  realTipBlockNumber: number | null,
): Promise<ProviderSnapshot> | ProviderSnapshot {
  switch (provider.kind) {
    case "http": {
      const url = provider.url;
      if (url === null) {
        // Not configured — report it, but never make a request.
        return {
          providerName: provider.name,
          kind: "http",
          status: "disabled",
          blockNumber: null,
          lagBlocks: null,
          gasPrice: null,
          balance: null,
          latencyMs: 0,
          error: `${provider.keyEnv ?? "API key"} is not set`,
        };
      }
      return fetchHttpProvider({ ...provider, url });
    }

    case "simulated": {
      if (realTipBlockNumber === null) {
        // No real tip available (all HTTP providers failed) — can't simulate.
        return {
          providerName: provider.name,
          kind: "simulated",
          status: "error",
          blockNumber: null,
          lagBlocks: null,
          gasPrice: null,
          balance: null,
          latencyMs: 0,
          error: "No real tip available to simulate from",
        };
      }

      const start = Date.now();
      const reading = getSimulatedReading(realTipBlockNumber);
      return {
        providerName: provider.name,
        kind: "simulated",
        status: "ok",
        blockNumber: BigInt(reading.blockNumber),
        lagBlocks: null, // filled in after median is re-computed with this result
        gasPrice: null,   // simulated nodes don't report gas
        balance: null,    // simulated nodes don't report balance
        latencyMs: Date.now() - start,
      };
    }

    default:
      // Exhaustive check — compile error if a ProviderConfig["kind"] variant
      // is added without a corresponding case above.
      return assertNever(provider);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Query every configured provider in parallel, compute the median block
 * number across successes, and return a single point-in-time snapshot.
 *
 * **STATELESS**: fully re-derivable from current inputs and the current
 * timestamp alone.  Has zero knowledge of previous snapshots, consecutive
 * check counts, health thresholds, or UI states.
 */
export async function checkAllProviders(): Promise<DivergenceSnapshot> {
  const timestamp = Date.now();

  // Separate providers into HTTP (need network) and simulated (need real tip).
  const httpProviders = PROVIDERS.filter(
    (p): p is HttpProviderConfig => p.kind === "http",
  );
  const simProviders = PROVIDERS.filter(
    (p): p is Extract<ProviderConfig, { kind: "simulated" }> =>
      p.kind === "simulated",
  );

  // Phase 1: Fetch all HTTP providers in parallel.
  const httpSettled = await Promise.allSettled(
    httpProviders.map((p) => fetchSingleProvider(p, null)),
  );
  const httpResults: ProviderSnapshot[] = httpSettled.map((result, i) => {
    if (result.status === "fulfilled") {
      return result.value as ProviderSnapshot;
    }
    return {
      providerName: httpProviders[i].name,
      kind: "http" as const,
      status: "error" as const,
      blockNumber: null,
      lagBlocks: null,
      gasPrice: null,
      balance: null,
      latencyMs: 0,
      error:
        result.reason instanceof Error
          ? result.reason.message
          : String(result.reason),
    };
  });

  // Phase 2: Compute median from HTTP providers (the real chain tip).
  const okBlocks = httpResults
    .filter(
      (p): p is ProviderSnapshot & { blockNumber: bigint } =>
        p.status === "ok" && p.blockNumber !== null,
    )
    .map((p) => p.blockNumber);

  const medianBlock = computeMedianBigInt(okBlocks);
  const realTip = medianBlock !== null ? Number(medianBlock) : null;

  // Phase 3: Generate simulated provider results using the real tip.
  const simResults: ProviderSnapshot[] = simProviders.map((p) => {
    const result = fetchSingleProvider(p, realTip);
    // fetchSingleProvider returns synchronously for "simulated" kind.
    return result as ProviderSnapshot;
  });

  // Combine all results in the original PROVIDERS order.
  const providers: ProviderSnapshot[] = [];
  let httpIdx = 0;
  let simIdx = 0;
  for (const p of PROVIDERS) {
    if (p.kind === "http") {
      providers.push(httpResults[httpIdx++]);
    } else if (p.kind === "simulated") {
      providers.push(simResults[simIdx++]);
    } else {
      assertNever(p);
    }
  }

  // Fill in lagBlocks: positive means behind the median.
  for (const p of providers) {
    if (medianBlock !== null && p.blockNumber !== null) {
      p.lagBlocks = Number(medianBlock - p.blockNumber);
    }
  }

  return { timestamp, medianBlock, providers };
}
