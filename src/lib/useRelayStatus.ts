"use client";

// ---------------------------------------------------------------------------
// lib/useRelayStatus.ts — Client-side polling for relay compliance data.
//
// Polls /api/relay-status at a configurable interval.  The API route itself
// has fetch-level caching (revalidate: 15s), so even frequent client polls
// won't translate into repeated external relay calls in production.
//
// RESILIENCE: On fetch failure, the last good data is preserved (not cleared)
// and the error is surfaced in parallel — stale data is more useful than
// blank during transient outages.
// ---------------------------------------------------------------------------

import { useState, useEffect, useRef } from "react";

// ---------------------------------------------------------------------------
// Wire-format types (what /api/relay-status returns)
// ---------------------------------------------------------------------------

export type RelayResultWire = {
  relayName: string;
  compliant: boolean;
  deliveredCount: number;
  slots: string[];
  error?: string;
};

export type RelayStatusResponse = {
  timestamp: number;
  recentCompliantShare: number;
  totalUniqueSlots: number;
  compliantSlots: number;
  neutralOnlySlots: number;
  relays: RelayResultWire[];
};

export type UseRelayStatusResult = {
  /** Latest relay compliance data, or null before first fetch. */
  data: RelayStatusResponse | null;
  /** Non-null when the most recent poll failed. */
  error: string | null;
  /** True during the very first fetch. */
  isLoading: boolean;
  /** Unix epoch ms of last successful relay poll, or null if never succeeded. */
  lastSuccessAt: number | null;
  /** Number of consecutive failed polls (reset to 0 on success). */
  consecutiveErrors: number;
};

/**
 * Polls `/api/relay-status` at the given interval.
 *
 * On error: preserves last good `data` (never nulls it), sets `error` for
 * UI display, and increments `consecutiveErrors`.  No tight retry loop —
 * the normal setInterval cadence is the only retry mechanism.
 */
export function useRelayStatus(
  pollIntervalMs: number,
): UseRelayStatusResult {
  const [data, setData] = useState<RelayStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastSuccessAt, setLastSuccessAt] = useState<number | null>(null);
  const [consecutiveErrors, setConsecutiveErrors] = useState(0);
  // Track whether we've ever succeeded — used to distinguish
  // "never loaded" from "loaded then failed".
  const hasEverSucceeded = useRef(false);

  useEffect(() => {
    let active = true;

    async function poll() {
      try {
        const res = await fetch("/api/relay-status");
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        }
        const json: RelayStatusResponse = await res.json();
        if (!active) return;

        setData(json);
        setError(null);
        setLastSuccessAt(Date.now());
        setConsecutiveErrors(0);
        hasEverSucceeded.current = true;
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[useRelayStatus] poll failed:", msg);

        // Show contextual error message based on whether we have stale data.
        if (hasEverSucceeded.current) {
          setError(`Relay data temporarily unavailable (${msg}) — showing last known data`);
        } else {
          setError(`Relay data temporarily unavailable (${msg})`);
        }
        setConsecutiveErrors((prev) => prev + 1);
        // Deliberately do NOT clear `data` — stale data is better than blank.
      } finally {
        if (active) setIsLoading(false);
      }
    }

    poll();
    const interval = setInterval(poll, pollIntervalMs);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [pollIntervalMs]);

  return { data, error, isLoading, lastSuccessAt, consecutiveErrors };
}
