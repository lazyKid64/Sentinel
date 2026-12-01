"use client";

// ---------------------------------------------------------------------------
// lib/useHistory.ts — Polls /api/history for the selected range.
// Keeps the last good data on failure, like the other hooks.
// ---------------------------------------------------------------------------

import { useEffect, useState } from "react";
import type { HistoryRange, HistoryResponse } from "./historyTypes";

const POLL_MS = 60_000;

export function useHistory(range: HistoryRange) {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedRange, setLoadedRange] = useState<HistoryRange | null>(null);

  useEffect(() => {
    let active = true;

    async function poll() {
      try {
        const res = await fetch(`/api/history?range=${range}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
        if (!active) return;
        setData(json as HistoryResponse);
        setLoadedRange(range);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      }
    }

    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [range]);

  return {
    data,
    error,
    /** True until data for the currently selected range has arrived. */
    isLoading: loadedRange !== range && error === null,
  };
}
