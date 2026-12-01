"use client";

// ---------------------------------------------------------------------------
// HistoryPanel — persisted trends: provider reliability, filtering-relay
// share over time, latency over time, and detected incidents.
// ---------------------------------------------------------------------------

import { useState } from "react";
import {
  CounterClockwiseClockIcon,
  ExclamationTriangleIcon,
} from "@radix-ui/react-icons";
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from "recharts";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useHistory } from "@/lib/useHistory";
import { HISTORY_RANGES, type HistoryRange } from "@/lib/historyTypes";

const PROVIDER_COLORS = ["#8FC2FF", "#FFB37A", "#E8ECF1", "#7EE2B8", "#F0A6CA"];

const TOOLTIP_STYLE = {
  backgroundColor: "rgba(10,11,15,0.8)",
  backdropFilter: "blur(12px)",
  border: "1px solid rgba(255,255,255,0.18)",
  borderRadius: 12,
  fontSize: 12,
  color: "var(--foreground)",
};
const TICK = { fill: "var(--muted-foreground)", fontSize: 11 };

function formatTick(t: number, range: HistoryRange) {
  const d = new Date(t);
  return range === "24h"
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" }) +
        (range === "7d" ? ` ${d.getHours()}h` : "");
}

function formatDuration(ms: number) {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

function uptimeClass(pct: number) {
  if (pct >= 99) return "text-emerald-400";
  if (pct >= 95) return "text-amber-400";
  return "text-red-400";
}

export default function HistoryPanel() {
  const [range, setRange] = useState<HistoryRange>("24h");
  const { data, error, isLoading } = useHistory(range);

  const providerNames = data?.providers.map((p) => p.provider) ?? [];
  const hasRpc = (data?.rpcSamples ?? 0) > 0;
  const hasRelay = (data?.relaySamples ?? 0) > 0;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-space text-xl font-semibold chrome-soft flex items-center gap-2">
            <CounterClockwiseClockIcon className="w-4 h-4 text-white/80" />
            History
          </h2>
          <p className="text-xs text-muted-foreground text-legible mt-1">
            {data
              ? `${data.rpcSamples.toLocaleString()} RPC samples · ${data.relaySamples.toLocaleString()} relay samples · stored in ${data.storage === "postgres" ? "Postgres" : "local PGlite"}`
              : "Persisted snapshots, sampled at most once a minute"}
          </p>
        </div>
        <div className="glass-panel rounded-full p-1 flex gap-1" role="tablist" aria-label="History range">
          {HISTORY_RANGES.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={range === r}
              onClick={() => setRange(r)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                range === r
                  ? "bg-white/90 text-black"
                  : "text-muted-foreground hover:text-foreground hover:bg-white/10"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="glass-panel flex items-center gap-3 rounded-2xl bg-amber-950/45! px-4 py-3">
          <ExclamationTriangleIcon className="w-4 h-4 text-amber-300 shrink-0" />
          <p className="text-xs text-amber-200">
            History unavailable: {error}
            {data && " — showing last loaded data"}
          </p>
        </div>
      )}

      {isLoading && !data ? (
        <div className="h-40 rounded-2xl bg-white/5 animate-pulse" />
      ) : !hasRpc && !hasRelay ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No history in this range yet. Samples are recorded while the dashboard
            is open, or on a schedule via <code className="font-mono">/api/collect</code>.
          </CardContent>
        </Card>
      ) : data ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Filtering share trend */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-space chrome-soft self-start">
                  Filtering-Relay Share
                </CardTitle>
                <CardDescription>
                  {data.relaySummary
                    ? `avg ${data.relaySummary.avg}% · min ${data.relaySummary.min}% · max ${data.relaySummary.max}%`
                    : "No relay samples in this range"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.relay.length < 2 ? (
                  <div className="h-[200px] flex items-center justify-center text-sm text-muted-foreground">
                    Need at least two time buckets to draw a trend ({data.relay.length}/2)
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={200}>
                    <AreaChart data={data.relay}>
                      <defs>
                        <linearGradient id="share-fill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#FFB37A" stopOpacity={0.45} />
                          <stop offset="100%" stopColor="#FFB37A" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="t"
                        type="number"
                        scale="time"
                        domain={["dataMin", "dataMax"]}
                        tickFormatter={(t: number) => formatTick(t, range)}
                        tick={TICK}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={32}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(v: number) => `${v}%`}
                        tick={TICK}
                        tickLine={false}
                        axisLine={false}
                        width={40}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        labelStyle={{ color: "var(--muted-foreground)" }}
                        labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        formatter={(v: any, name: any) => [`${v}%`, name]}
                      />
                      <Area
                        type="monotone"
                        dataKey="filteringShare"
                        name="Via filtering relay"
                        stroke="#FFB37A"
                        strokeWidth={2}
                        fill="url(#share-fill)"
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="notViaMonitoredShare"
                        name="Not via monitored relays"
                        stroke="#8FC2FF"
                        strokeDasharray="4 4"
                        dot={false}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Latency trend */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-space chrome-soft self-start">
                  Latency
                </CardTitle>
                <CardDescription>
                  Average response time per {data.bucketSeconds >= 3600 ? `${data.bucketSeconds / 3600}h` : `${data.bucketSeconds / 60}m`} bucket
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.latency.length < 2 ? (
                  <div className="h-[200px] flex items-center justify-center text-sm text-muted-foreground">
                    Need at least two time buckets to draw a trend ({data.latency.length}/2)
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={data.latency}>
                      <XAxis
                        dataKey="t"
                        type="number"
                        scale="time"
                        domain={["dataMin", "dataMax"]}
                        tickFormatter={(t: number) => formatTick(t, range)}
                        tick={TICK}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={32}
                      />
                      <YAxis
                        tickFormatter={(v: number) => `${v}ms`}
                        tick={TICK}
                        tickLine={false}
                        axisLine={false}
                        width={56}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        labelStyle={{ color: "var(--muted-foreground)" }}
                        labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        formatter={(v: any, name: any) => [`${v} ms`, name]}
                      />
                      <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                      {providerNames.map((name, i) => (
                        <Line
                          key={name}
                          type="monotone"
                          dataKey={name}
                          stroke={PROVIDER_COLORS[i % PROVIDER_COLORS.length]}
                          strokeWidth={2}
                          dot={false}
                          connectNulls
                          isAnimationActive={false}
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Reliability table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-space chrome-soft self-start">
                Provider Reliability
              </CardTitle>
              <CardDescription>
                Uptime counts a sample as up when the provider answered and was at
                most 3 blocks behind the median
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/12 hover:bg-transparent">
                    <TableHead>Provider</TableHead>
                    <TableHead className="text-right">Uptime</TableHead>
                    <TableHead className="text-right">Reachable</TableHead>
                    <TableHead className="text-right">p50</TableHead>
                    <TableHead className="text-right">p95</TableHead>
                    <TableHead className="text-right">Avg lag</TableHead>
                    <TableHead className="text-right">Samples</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.providers.map((p) => (
                    <TableRow key={p.provider} className="border-white/8 hover:bg-white/5">
                      <TableCell className="font-medium">{p.provider}</TableCell>
                      <TableCell className={`text-right font-mono tabular-nums ${uptimeClass(p.uptimePct)}`}>
                        {p.uptimePct.toFixed(2)}%
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {p.reachablePct.toFixed(1)}%
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {p.p50LatencyMs !== null ? `${p.p50LatencyMs}ms` : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {p.p95LatencyMs !== null ? `${p.p95LatencyMs}ms` : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {p.avgLagBlocks !== null ? p.avgLagBlocks.toFixed(2) : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {p.samples.toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Incidents */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-space chrome-soft self-start">
                Incidents
              </CardTitle>
              <CardDescription>
                Three or more consecutive samples where a provider was unreachable
                or more than 3 blocks behind
              </CardDescription>
            </CardHeader>
            <CardContent className={data.incidents.length ? "p-0" : undefined}>
              {data.incidents.length === 0 ? (
                <p className="text-sm text-muted-foreground py-2">
                  No incidents in this range.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="border-white/12 hover:bg-transparent">
                      <TableHead>Provider</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Started</TableHead>
                      <TableHead className="text-right">Duration</TableHead>
                      <TableHead className="text-right">Max lag</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.incidents.map((i) => (
                      <TableRow key={`${i.provider}-${i.start}`} className="border-white/8 hover:bg-white/5">
                        <TableCell className="font-medium">{i.provider}</TableCell>
                        <TableCell>
                          <span className={i.kind === "down" ? "text-red-400" : "text-amber-400"}>
                            {i.kind === "down" ? "Unreachable" : "Lagging"}
                          </span>
                          {i.ongoing && (
                            <span className="ml-2 text-xs rounded-full border border-red-400/40 bg-red-500/15 px-2 py-0.5 text-red-300">
                              ongoing
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-xs text-muted-foreground">
                          {new Date(i.start).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatDuration(i.end - i.start + 60_000)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {i.maxLagBlocks ?? "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </section>
  );
}
