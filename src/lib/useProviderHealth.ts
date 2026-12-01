"use client";

// ---------------------------------------------------------------------------
// lib/useProviderHealth.ts — Client-side rolling window & classification.
//
// This is where "consecutive lagging checks" logic correctly lives:
// it only needs to survive across polls within one browser session,
// and React state/refs are the right home for that.
// ---------------------------------------------------------------------------

import { useState, useEffect, useRef, useCallback } from "react";
import type { ClassifiedProvider } from "./router";
import { classify as classifyReadings, CONSECUTIVE_THRESHOLD, type Reading } from "./health";

// ---------------------------------------------------------------------------
// Wire-format types (what /api/rpc-status returns — bigints as strings)
// ---------------------------------------------------------------------------

/** One provider's reading as JSON from the API (bigints serialised). */
export type ProviderSnapshotWire = {
  providerName: string;
  kind: "http" | "simulated";
  status: "ok" | "error" | "timeout" | "disabled";
  blockNumber: string | null;
  lagBlocks: number | null;
  gasPrice: string | null;
  balance: string | null;
  latencyMs: number;
  error?: string;
};

/** Full API response from GET /api/rpc-status. */
export type RpcStatusResponse = {
  timestamp: number;
  medianBlock: string | null;
  providers: ProviderSnapshotWire[];
};

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/** One row of the block-number history chart (Recharts data point). */
export type BlockHistoryEntry = {
  /** Poll index (monotonically increasing). */
  poll: number;
  /** ISO timestamp label for the X axis. */
  time: string;
} & Record<string, number | string>;
// ^ providerName keys are added dynamically with their block numbers.

const MAX_HISTORY = 20;

export type UseProviderHealthResult = {
  /** Providers with health classification applied. */
  classifiedProviders: ClassifiedProvider[];
  /** Raw API response from the most recent poll, or null before first poll. */
  lastSnapshot: RpcStatusResponse | null;
  /** Last ~20 polls of block numbers per provider, for a Recharts LineChart. */
  blockHistory: BlockHistoryEntry[];
  /** Non-null when the most recent poll failed. */
  error: string | null;
  /** True during the very first fetch before any data arrives. */
  isLoading: boolean;
  /** Unix epoch ms of last successful poll, or null if never succeeded. */
  lastSuccessAt: number | null;
  /** Number of consecutive failed polls (reset to 0 on success). */
  consecutiveErrors: number;
};

/**
 * Polls `/api/rpc-status` at `pollIntervalMs` and classifies each provider:
 *
 * - **unhealthy**: lagBlocks > 3 on ALL of the last 3 consecutive readings.
 * - **lagging**:   lagBlocks > 3 on the most recent reading, but not yet
 *                  3 in a row.
 * - **down**:      the latest request errored or timed out.
 * - **disabled**:  not configured (API key missing).
 * - **healthy**:   otherwise.
 *
 * The rolling window is kept in a React ref scoped to this hook instance —
 * never a module-level variable — so multiple instances are independent and
 * the window resets naturally on unmount/remount.
 */
export function useProviderHealth(
  pollIntervalMs: number,
): UseProviderHealthResult {
  const [classifiedProviders, setClassifiedProviders] = useState<
    ClassifiedProvider[]
  >([]);
  const [lastSnapshot, setLastSnapshot] = useState<RpcStatusResponse | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [blockHistory, setBlockHistory] = useState<BlockHistoryEntry[]>([]);
  const [lastSuccessAt, setLastSuccessAt] = useState<number | null>(null);
  const [consecutiveErrors, setConsecutiveErrors] = useState(0);
  const pollCountRef = useRef(0);

  // Rolling window: providerName → last N readings.
  // Stored in a ref so updates don't trigger re-renders on their own;
  // we derive the rendered state (classifiedProviders) explicitly.
  const lagHistoryRef = useRef<Map<string, Reading[]>>(new Map());

  /**
   * Given the raw provider list from one API response, update the rolling
   * window and return a classified copy.
   */
  const classify = useCallback(
    (providers: ProviderSnapshotWire[]): ClassifiedProvider[] => {
      const history = lagHistoryRef.current;

      return providers.map((p) => {
        // Push the latest reading into the rolling window (rules: lib/health.ts).
        const prev = history.get(p.providerName) ?? [];
        const updated = [...prev, { status: p.status, lagBlocks: p.lagBlocks }].slice(
          -CONSECUTIVE_THRESHOLD,
        );
        history.set(p.providerName, updated);
        const health = classifyReadings(updated);

        return { ...p, health };
      });
    },
    [], // No external deps — lagHistoryRef is stable across renders.
  );

  useEffect(() => {
    let active = true;

    async function poll() {
      try {
        const res = await fetch("/api/rpc-status");
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        }
        const data: RpcStatusResponse = await res.json();
        if (!active) return;

        setLastSnapshot(data);
        setClassifiedProviders(classify(data.providers));
        setError(null);
        setLastSuccessAt(Date.now());
        setConsecutiveErrors(0);

        // Append to block history for chart.
        pollCountRef.current += 1;
        const entry: BlockHistoryEntry = {
          poll: pollCountRef.current,
          time: new Date(data.timestamp).toLocaleTimeString(),
        };
        for (const p of data.providers) {
          if (p.blockNumber !== null) {
            entry[p.providerName] = Number(BigInt(p.blockNumber));
          }
        }
        setBlockHistory((prev) => [...prev, entry].slice(-MAX_HISTORY));
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[useProviderHealth] poll failed:", msg);
        setError(msg);
        setConsecutiveErrors((prev) => prev + 1);
        // Deliberately do NOT clear classifiedProviders or lastSnapshot —
        // stale data is more useful than blank during transient outages.
      } finally {
        if (active) setIsLoading(false);
      }
    }

    // Fire immediately, then repeat on interval.
    poll();
    const interval = setInterval(poll, pollIntervalMs);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [pollIntervalMs, classify]);

  return {
    classifiedProviders,
    lastSnapshot,
    blockHistory,
    error,
    isLoading,
    lastSuccessAt,
    consecutiveErrors,
  };
}
