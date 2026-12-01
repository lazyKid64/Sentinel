"use client";

import { useMemo, useState, useEffect } from "react";
import {
  LockClosedIcon,
  ActivityLogIcon,
  ArrowRightIcon,
  ExclamationTriangleIcon,
  CrossCircledIcon,
  ClockIcon,
} from "@radix-ui/react-icons";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { useProviderHealth } from "@/lib/useProviderHealth";
import { useRelayStatus } from "@/lib/useRelayStatus";
import { getBestProvider } from "@/lib/router";
import HistoryPanel from "@/components/HistoryPanel";
import type { HealthStatus } from "@/lib/router";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const RPC_POLL_MS = 8_000;
const RELAY_POLL_MS = 8_000;

/** Distinct line colours for the block-number chart. */
const PROVIDER_COLORS = [
  "#8FC2FF", // ice blue (sheen cool)
  "#FFB37A", // amber (sheen warm)
  "#E8ECF1", // polished silver
  "#7EE2B8", // mint
  "#F0A6CA", // rose
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function healthBadge(health: HealthStatus) {
  switch (health) {
    case "healthy":
      return (
        <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20">
          Healthy
        </Badge>
      );
    case "lagging":
      return (
        <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/30 hover:bg-amber-500/20">
          Lagging
        </Badge>
      );
    case "unhealthy":
      return (
        <Badge className="bg-red-500/15 text-red-400 border-red-500/30 hover:bg-red-500/20">
          Unhealthy
        </Badge>
      );
    case "down":
      return (
        <Badge className="bg-red-500/25 text-red-300 border-red-500/40 hover:bg-red-500/30">
          Unreachable
        </Badge>
      );
    case "disabled":
      return (
        <Badge className="bg-white/5 text-muted-foreground border-white/15 hover:bg-white/10">
          Not configured
        </Badge>
      );
  }
}

/** Segmented bar for the block breakdown. */
function BreakdownBar({
  parts,
}: {
  parts: { label: string; value: number; color: string }[];
}) {
  const total = parts.reduce((n, p) => n + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/10">
        {parts.map((p) => (
          <div
            key={p.label}
            style={{ width: `${(p.value / total) * 100}%`, backgroundColor: p.color }}
            title={`${p.label}: ${p.value}`}
          />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {parts.map((p) => (
          <span key={p.label} className="flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
            {p.label}
            <span className="ml-auto font-mono tabular-nums text-foreground/80">{p.value}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function formatBlockNumber(bn: string | null): string {
  if (!bn) return "—";
  const n = Number(bn);
  return n.toLocaleString();
}

/**
 * Render a human-readable "X s ago" label, updating live.
 * Returns null if no timestamp has been recorded yet.
 */
function useTimeAgo(epochMs: number | null): string | null {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (epochMs === null) return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [epochMs]);

  if (epochMs === null) return null;
  const diffSec = Math.max(0, Math.round((now - epochMs) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  return `${Math.floor(diffSec / 60)}m ${diffSec % 60}s ago`;
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export default function Dashboard() {
  const {
    classifiedProviders,
    lastSnapshot,
    blockHistory,
    error: rpcError,
    isLoading: rpcLoading,
    lastSuccessAt: rpcLastSuccess,
    consecutiveErrors: rpcConsecErrors,
  } = useProviderHealth(RPC_POLL_MS);

  const {
    data: relayData,
    error: relayError,
    isLoading: relayLoading,
    lastSuccessAt: relayLastSuccess,
    consecutiveErrors: relayConsecErrors,
  } = useRelayStatus(RELAY_POLL_MS);

  const rpcTimeAgo = useTimeAgo(rpcLastSuccess);
  const relayTimeAgo = useTimeAgo(relayLastSuccess);

  const routeSelection = useMemo(() => {
    if (classifiedProviders.length === 0) return null;
    try {
      return getBestProvider(classifiedProviders);
    } catch {
      // All providers filtered out (e.g. only simulated + all errored).
      return null;
    }
  }, [classifiedProviders]);

  // All providers unreachable: we have data but every provider has status "error" or "timeout".
  const allProvidersDown =
    !rpcLoading &&
    classifiedProviders.length > 0 &&
    classifiedProviders
      .filter((p) => p.kind === "http" && p.status !== "disabled")
      .every((p) => p.status === "error" || p.status === "timeout");

  // Derive provider names for chart lines.
  const providerNames = useMemo(() => {
    if (classifiedProviders.length === 0) return [];
    return classifiedProviders.map((p) => p.providerName);
  }, [classifiedProviders]);

  return (
    <div className="flex flex-col min-h-screen">
      {/* ─── Header ─────────────────────────────────────────────── */}
      <header className="sticky top-0 z-20 px-4 sm:px-6 lg:px-8 pt-4">
        <div className="glass-panel glass-heavy rounded-2xl max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="flex items-center justify-center w-9 h-9 rounded-xl border border-white/25"
              style={{
                background:
                  "radial-gradient(circle at 30% 25%, rgba(255,255,255,0.55), rgba(255,255,255,0.08) 45%, rgba(0,0,0,0.6) 100%)",
                boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4), 0 0 18px rgba(143,194,255,0.25)",
              }}
            >
              <LockClosedIcon className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight chrome-soft font-space">
                Sentinel
              </h1>
              <p className="text-xs text-muted-foreground">
                Ethereum Censorship Resistance Monitor
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            {/* Live indicator — red when all providers down or consecutive errors */}
            {rpcConsecErrors >= 3 || allProvidersDown ? (
              <>
                <span className="inline-block w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                <span className="text-red-400">Connection Issues</span>
              </>
            ) : (
              <>
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse-live shadow-[0_0_10px_#34d399]" />
                Live
              </>
            )}
            {lastSnapshot && (
              <span className="ml-2 font-mono tabular-nums rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-foreground/90">
                Block{" "}
                {formatBlockNumber(lastSnapshot.medianBlock)}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* ─── Main content ───────────────────────────────────────── */}
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full space-y-6">

        {/* ── "Last successful update" bar ─────────────────────── */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground text-legible">
          <div className="flex items-center gap-1.5">
            <ClockIcon className="w-3.5 h-3.5" />
            RPC data:{" "}
            {rpcTimeAgo ? (
              <span className={rpcConsecErrors >= 2 ? "text-amber-400 font-medium" : ""}>
                {rpcTimeAgo}
              </span>
            ) : (
              <span>loading…</span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <ClockIcon className="w-3.5 h-3.5" />
            Relay data:{" "}
            {relayTimeAgo ? (
              <span className={relayConsecErrors >= 2 ? "text-amber-400 font-medium" : ""}>
                {relayTimeAgo}
              </span>
            ) : (
              <span>loading…</span>
            )}
          </div>
        </div>

        {/* ── All-providers-down banner ────────────────────────── */}
        {allProvidersDown && (
          <div className="glass-panel flex items-center gap-3 rounded-2xl bg-red-950/50! px-4 py-3 animate-slide-in">
            <CrossCircledIcon className="w-5 h-5 text-red-300 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-red-300">
                All RPC providers unreachable
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Every configured provider returned an error or timed out.
                The dashboard will automatically resume when connectivity is
                restored. Showing last known data below.
              </p>
            </div>
          </div>
        )}

        {/* ── RPC fetch error banner (network/server failures) ── */}
        {rpcError && !allProvidersDown && (
          <div className="glass-panel flex items-center gap-3 rounded-2xl bg-amber-950/45! px-4 py-3 animate-slide-in">
            <ExclamationTriangleIcon className="w-4 h-4 text-amber-400 shrink-0" />
            <p className="text-xs text-amber-200">
              RPC poll error: {rpcError}
              {rpcConsecErrors > 1 && ` (${rpcConsecErrors} consecutive failures)`}
            </p>
          </div>
        )}

        {/* ── Relay error banner ───────────────────────────────── */}
        {relayError && (
          <div className="glass-panel flex items-center gap-3 rounded-2xl bg-amber-950/45! px-4 py-3 animate-slide-in">
            <ExclamationTriangleIcon className="w-4 h-4 text-amber-400 shrink-0" />
            <p className="text-xs text-amber-200">
              {relayError}
              {relayConsecErrors > 1 && ` (${relayConsecErrors} consecutive failures)`}
            </p>
          </div>
        )}

        {/* ── Top stats row ─────────────────────────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Relay compliance */}
          <Card className="md:col-span-1">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5">
                <LockClosedIcon className="w-3.5 h-3.5" />
                Filtering-Relay Block Share
              </CardDescription>
            </CardHeader>
            <CardContent>
              {relayLoading ? (
                <div className="h-10 rounded-lg bg-white/10 animate-pulse" />
              ) : relayData ? (
                <>
                  <p className="text-4xl font-bold tabular-nums tracking-tight chrome-text font-plex">
                    {relayData.window ? `${relayData.filteringShare}%` : "—"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    {relayData.window
                      ? `Of all ${relayData.totalBlocks} blocks in the last ~${Math.round(
                          ((relayData.window.endSlot - relayData.window.startSlot + 1) * 12) / 60,
                        )} min, the share that reached the chain through a relay that filters OFAC-sanctioned transactions.`
                      : "No relay responded this round."}
                  </p>
                  {relayData.window && (
                    <div className="mt-3">
                      <BreakdownBar
                        parts={[
                          { label: "Filtering only", value: relayData.filteringOnly, color: "#FFB37A" },
                          { label: "Both kinds", value: relayData.both, color: "#E8C9A8" },
                          { label: "Neutral only", value: relayData.neutralOnly, color: "#8FC2FF" },
                          { label: "No monitored relay", value: relayData.notViaMonitored, color: "#5b606a" },
                        ]}
                      />
                    </div>
                  )}
                  {relayError && (
                    <p className="text-xs text-amber-400/80 mt-2 italic">
                      ⚠ Stale — {relayTimeAgo}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Relay data temporarily unavailable
                </p>
              )}
            </CardContent>
          </Card>

          {/* Routing status */}
          <Card className="md:col-span-1">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5">
                <ArrowRightIcon className="w-3.5 h-3.5" />
                Active Route
              </CardDescription>
            </CardHeader>
            <CardContent>
              {rpcLoading ? (
                <div className="h-10 rounded-lg bg-white/10 animate-pulse" />
              ) : allProvidersDown ? (
                <div className="flex items-center gap-2 text-red-400">
                  <CrossCircledIcon className="w-4 h-4" />
                  <p className="text-sm font-medium">No route available</p>
                </div>
              ) : routeSelection ? (
                <>
                  <p className="text-2xl font-bold tracking-tight sheen-text font-space">
                    {routeSelection.provider.providerName}
                  </p>
                  {routeSelection.degraded && (
                    <div className="flex items-center gap-1.5 mt-2 text-amber-400 text-xs animate-slide-in">
                      <ExclamationTriangleIcon className="w-3.5 h-3.5" />
                      Degraded mode — all providers unhealthy
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    Latency: {routeSelection.provider.latencyMs}ms
                  </p>
                </>
              ) : null}
            </CardContent>
          </Card>

          {/* Provider count summary */}
          <Card className="md:col-span-1">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5">
                <ActivityLogIcon className="w-3.5 h-3.5" />
                Provider Health
              </CardDescription>
            </CardHeader>
            <CardContent>
              {rpcLoading ? (
                <div className="h-10 rounded-lg bg-white/10 animate-pulse" />
              ) : (
                <>
                  <div className="flex items-baseline gap-4">
                    <div>
                      <span className="text-3xl font-bold tabular-nums text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.45)]">
                        {
                          classifiedProviders.filter(
                            (p) => p.health === "healthy",
                          ).length
                        }
                      </span>
                      <span className="text-xs text-muted-foreground ml-1">
                        healthy
                      </span>
                    </div>
                    <div>
                      <span className="text-3xl font-bold tabular-nums text-amber-400 drop-shadow-[0_0_12px_rgba(251,191,36,0.45)]">
                        {
                          classifiedProviders.filter(
                            (p) => p.health === "lagging",
                          ).length
                        }
                      </span>
                      <span className="text-xs text-muted-foreground ml-1">
                        lagging
                      </span>
                    </div>
                    <div>
                      <span className="text-3xl font-bold tabular-nums text-red-400 drop-shadow-[0_0_12px_rgba(248,113,113,0.45)]">
                        {
                          classifiedProviders.filter(
                            (p) => p.health === "unhealthy",
                          ).length
                        }
                      </span>
                      <span className="text-xs text-muted-foreground ml-1">
                        unhealthy
                      </span>
                    </div>
                    <div>
                      <span className="text-3xl font-bold tabular-nums text-red-300 drop-shadow-[0_0_12px_rgba(248,113,113,0.45)]">
                        {classifiedProviders.filter((p) => p.health === "down").length}
                      </span>
                      <span className="text-xs text-muted-foreground ml-1">
                        down
                      </span>
                    </div>
                  </div>
                  {classifiedProviders.some((p) => p.health === "disabled") && (
                    <p className="text-xs text-muted-foreground mt-3">
                      {classifiedProviders.filter((p) => p.health === "disabled").length} not
                      configured (API key missing)
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ── Provider status table ────────────────────────────── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-space chrome-soft self-start">Provider Status</CardTitle>
            <CardDescription>
              Live RPC divergence monitor — polling every {RPC_POLL_MS / 1000}s
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="border-white/12 hover:bg-transparent">
                  <TableHead className="w-[160px]">Provider</TableHead>
                  <TableHead className="text-right">Block Number</TableHead>
                  <TableHead className="text-right">Lag</TableHead>
                  <TableHead className="text-right">Latency</TableHead>
                  <TableHead className="text-right">Gas Price</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {classifiedProviders.length === 0 && !rpcLoading ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center text-muted-foreground py-8"
                    >
                      {rpcError
                        ? "Unable to reach API — retrying…"
                        : "No data yet — waiting for first poll…"}
                    </TableCell>
                  </TableRow>
                ) : (
                  classifiedProviders.map((p) => (
                    <TableRow
                      key={p.providerName}
                      className="border-white/8 animate-slide-in hover:bg-white/5"
                    >
                      <TableCell className="font-medium">
                        {p.providerName}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-sm">
                        {p.status === "disabled" ? (
                          <span className="text-muted-foreground text-xs">
                            {p.error ?? "not configured"}
                          </span>
                        ) : p.status === "error" || p.status === "timeout" ? (
                          <span className="text-red-400/60 text-xs">
                            {p.error ? p.error.slice(0, 40) : "error"}
                          </span>
                        ) : (
                          formatBlockNumber(p.blockNumber)
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-sm">
                        {p.lagBlocks !== null ? (
                          p.lagBlocks === 0 ? (
                            <span className="text-muted-foreground">0</span>
                          ) : (
                            <span
                              className={
                                p.lagBlocks > 3
                                  ? "text-red-400"
                                  : "text-amber-400"
                              }
                            >
                              -{p.lagBlocks}
                            </span>
                          )
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-sm">
                        {p.latencyMs}ms
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-xs text-muted-foreground">
                        {p.gasPrice
                          ? `${(Number(p.gasPrice) / 1e9).toFixed(1)} Gwei`
                          : "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        {healthBadge(p.health)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* ── Block number chart ───────────────────────────────── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-space chrome-soft self-start">
              Block Number History
            </CardTitle>
            <CardDescription>
              Last {blockHistory.length} polls — diverging lines indicate a
              provider falling behind
            </CardDescription>
          </CardHeader>
          <CardContent>
            {blockHistory.length < 2 ? (
              <div className="flex items-center justify-center h-[260px] text-muted-foreground text-sm">
                Collecting data… ({blockHistory.length}/2 polls minimum)
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={blockHistory}>
                  <XAxis
                    dataKey="time"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={["dataMin - 2", "dataMax + 2"]}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => v.toLocaleString()}
                    width={90}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "rgba(10,11,15,0.8)",
                      backdropFilter: "blur(12px)",
                      border: "1px solid rgba(255,255,255,0.18)",
                      borderRadius: 12,
                      fontSize: 12,
                      color: "var(--foreground)",
                    }}
                    labelStyle={{ color: "var(--muted-foreground)" }}
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    formatter={(value: any) => [
                      typeof value === "number" ? value.toLocaleString() : String(value ?? ""),
                      "",
                    ]}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                  />
                  {providerNames.map((name, i) => (
                    <Line
                      key={name}
                      type="monotone"
                      dataKey={name}
                      stroke={PROVIDER_COLORS[i % PROVIDER_COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 3 }}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* ── Relay breakdown ──────────────────────────────────── */}
        {relayData && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-space chrome-soft self-start">
                  Relay Breakdown
                </CardTitle>
                <CardDescription>
                  {relayData.window
                    ? `Slots ${relayData.window.startSlot.toLocaleString()}–${relayData.window.endSlot.toLocaleString()} · ${relayData.relays.filter((r) => !r.error).length}/${relayData.relays.length} relays responding`
                    : "No relay responded this round"}
                  {relayError && (
                    <span className="text-amber-400/80 ml-2">(stale data)</span>
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="border-white/12 hover:bg-transparent">
                      <TableHead>Relay</TableHead>
                      <TableHead className="text-center">Policy</TableHead>
                      <TableHead className="text-right">Delivered</TableHead>
                      <TableHead className="text-right">Exclusive</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...relayData.relays]
                      .sort((a, b) => b.delivered - a.delivered)
                      .map((r) => (
                        <TableRow key={r.relayName} className="border-white/8 hover:bg-white/5">
                          <TableCell className="font-medium">
                            {r.relayName}
                            {r.error && (
                              <span className="block text-red-400/70 text-xs font-normal">
                                {r.error}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            {r.filtering ? (
                              <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/30">
                                Filtering
                              </Badge>
                            ) : (
                              <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
                                Neutral
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {r.delivered}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                            {r.exclusive}
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
                <p className="px-4 py-3 text-[11px] text-muted-foreground border-t border-white/8">
                  The same block is often delivered by several relays, so
                  &ldquo;Delivered&rdquo; overlaps. &ldquo;Exclusive&rdquo; counts blocks only that relay delivered.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base font-space chrome-soft self-start">
                  Top Builders
                </CardTitle>
                <CardDescription>
                  Who built the blocks in this window, and how many of them
                  went through a filtering relay
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {relayData.builders.length === 0 ? (
                  <p className="px-4 pb-4 text-sm text-muted-foreground">No builder data yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="border-white/12 hover:bg-transparent">
                        <TableHead>Builder</TableHead>
                        <TableHead className="text-right">Blocks</TableHead>
                        <TableHead className="w-[40%]">Via filtering relay</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {relayData.builders.map((b) => {
                        const pct = b.blocks ? Math.round((b.viaFiltering / b.blocks) * 100) : 0;
                        return (
                          <TableRow key={b.builder} className="border-white/8 hover:bg-white/5">
                            <TableCell
                              className={b.labeled ? "font-medium" : "font-mono text-xs text-muted-foreground"}
                              title={b.pubkeys > 1 ? `${b.pubkeys} builder keys` : undefined}
                            >
                              {b.builder}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {b.blocks}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 flex-1 rounded-full bg-white/10 overflow-hidden">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${pct}%`,
                                      background: "linear-gradient(90deg, #FFB37A, #fff3e6)",
                                    }}
                                  />
                                </div>
                                <span className="w-9 text-right font-mono tabular-nums text-xs">
                                  {pct}%
                                </span>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── History ──────────────────────────────────────────── */}
        <HistoryPanel />
      </main>

      {/* ─── Footer ─────────────────────────────────────────────── */}
      <footer className="py-6 text-center text-xs text-muted-foreground text-legible">
        <div className="chrome-rule max-w-3xl mx-auto mb-4 opacity-60" />
        Sentinel — Hackathon project for the Censorship Resistance track.
        Data is sampled from our configured relay/provider list, not all of
        Ethereum.
      </footer>
    </div>
  );
}
