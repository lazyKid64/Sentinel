"use client";

import { useEffect, useState, useRef, useMemo } from "react";
import { useRelayStatus } from "@/lib/useRelayStatus";
import { useProviderHealth } from "@/lib/useProviderHealth";
import type { ClassifiedProvider } from "@/lib/router";
import type { HealthStatus } from "@/lib/router";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Legend,
  Tooltip
} from "recharts";

/** Distinct line colours for the block-number chart (matches dashboard). */
const PROVIDER_COLORS = [
  "#8FC2FF", // ice blue (sheen cool)
  "#FFB37A", // amber (sheen warm)
  "#E8ECF1", // polished silver
  "#7EE2B8", // mint
  "#F0A6CA", // rose
];

// ---------------------------------------------------------------------------
// Adapters — pure functions that convert dashboard shapes to landing UI needs
// ---------------------------------------------------------------------------

type GraphNode = { cx: string; cy: string; fill: string; label: string };

/** Fades hero-only layers out at the bottom edge so they blend into the backdrop. */
const HERO_FEATHER = "linear-gradient(to bottom, #000 0%, #000 72%, transparent 100%)";

const HEALTH_COLOR_MAP: Record<HealthStatus, string> = {
  healthy: "var(--healthy-lp)",
  lagging: "var(--degraded-lp)",
  unhealthy: "var(--unhealthy-lp)",
  down: "var(--unhealthy-lp)",
  disabled: "var(--muted-lp)",
};

/** Map providers to radial SVG positions around a center hub, colored by health. */
function toGraphNodes(providers: readonly ClassifiedProvider[]): GraphNode[] {
  const count = providers.length;
  if (count === 0) return [];
  const cx = 50; // center %
  const cy = 50;
  const radius = 25; // % from center
  return providers.map((p, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI / 2; // start at top
    return {
      cx: `${cx + radius * Math.cos(angle)}%`,
      cy: `${cy + radius * Math.sin(angle)}%`,
      fill: HEALTH_COLOR_MAP[p.health],
      label: p.providerName,
    };
  });
}

/** Derive the worst overall network health for accent color driving. */
function getNetworkAccent(providers: readonly ClassifiedProvider[]): string {
  if (providers.some(p => p.health === "unhealthy" || p.health === "down")) return "var(--unhealthy-lp)";
  if (providers.some(p => p.health === "lagging")) return "var(--degraded-lp)";
  if (providers.length > 0) return "var(--healthy-lp)";
  return "var(--chrome-accent)"; // no data yet
}

type DeckCard = {
  id: string;
  health: HealthStatus;
  latencyMs: number;
  blockNumber: string | null;
};

/** Convert a ClassifiedProvider to the shape the deck card UI needs. */
function toDeckCard(p: ClassifiedProvider): DeckCard {
  return {
    id: p.providerName,
    health: p.health,
    latencyMs: p.latencyMs,
    blockNumber: p.blockNumber,
  };
}

/** A health-transition event tracked client-side. */
type DivergenceEvent = {
  timestamp: number;
  providerName: string;
  from: HealthStatus;
  to: HealthStatus;
};

/** Track health transitions across polls. Pure client-side derived state. */
function useDivergenceEvents(providers: readonly ClassifiedProvider[]): DivergenceEvent[] {
  const [events, setEvents] = useState<DivergenceEvent[]>([]);
  const prevHealthRef = useRef<Record<string, HealthStatus>>({});

  useEffect(() => {
    if (providers.length === 0) return;
    const prev = prevHealthRef.current;
    const now = Date.now();

    for (const p of providers) {
      const old = prev[p.providerName];
      if (old && old !== p.health) {
        setEvents(e => [{ timestamp: now, providerName: p.providerName, from: old, to: p.health }, ...e].slice(0, 50));
      }
      prev[p.providerName] = p.health;
    }
  }, [providers]);

  return events;
}


export default function HeroTestPage() {
  const [reducedMotion, setReducedMotion] = useState(false);
  const { data: relayData, lastSuccessAt, isLoading: relayLoading } = useRelayStatus(8_000);
  const { classifiedProviders, blockHistory } = useProviderHealth(8_000);
  const graphNodes = toGraphNodes(classifiedProviders);
  const networkAccent = getNetworkAccent(classifiedProviders);
  const divergenceEvents = useDivergenceEvents(classifiedProviders);

  const providerNames = useMemo(() => {
    if (classifiedProviders.length === 0) return [];
    return classifiedProviders.map(p => p.providerName);
  }, [classifiedProviders]);

  // --- Scroll State ---
  const [progress, setProgress] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelWidthPx, setPanelWidthPx] = useState(0);

  // --- Deck Drag State ---
  const [deck, setDeck] = useState<DeckCard[]>([]);
  const deckInitializedRef = useRef(false);
  const deckRef = useRef<HTMLDivElement>(null);
  const [startX, setStartX] = useState(0);
  const [dx, setDx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [animatingSwipe, setAnimatingSwipe] = useState<number | null>(null);

  const throwCard = (direction: number) => {
    if (animatingSwipe !== null) return;
    setAnimatingSwipe(direction);
    setDx(direction * (deckRef.current?.offsetWidth || 256) * 1.3);

    setTimeout(() => {
      setDeck(prev => [...prev.slice(1), prev[0]]);
      setDx(0);
      setAnimatingSwipe(null);
    }, 300);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (animatingSwipe !== null) return;
    setStartX(e.clientX);
    setDx(0);
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setDx(e.clientX - startX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);

    const deckWidth = deckRef.current?.offsetWidth || 256;
    if (Math.abs(dx) > deckWidth * 0.1) {
      throwCard(Math.sign(dx));
    } else {
      setDx(0);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") throwCard(-1);
    if (e.key === "ArrowRight") throwCard(1);
  };
  // --- Sync deck from live provider data ---
  useEffect(() => {
    if (classifiedProviders.length === 0) return;
    const liveCards = classifiedProviders.map(toDeckCard);
    if (!deckInitializedRef.current) {
      // First load: initialize deck order
      setDeck(liveCards);
      deckInitializedRef.current = true;
    } else {
      // Subsequent polls: update data in-place preserving user's drag order
      setDeck(prev => prev.map(card => {
        const updated = liveCards.find(c => c.id === card.id);
        return updated ?? card;
      }));
    }
  }, [classifiedProviders]);

  useEffect(() => {
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReducedMotion(isReduced);

    // Read initial panel width
    if (panelRef.current) {
      setPanelWidthPx(panelRef.current.getBoundingClientRect().width);
    }

    const handleResize = () => {
      if (panelRef.current) {
        setPanelWidthPx(panelRef.current.getBoundingClientRect().width);
      }
    };

    const handleScroll = () => {
      const scrollY = window.scrollY;
      const rawProgress = scrollY / 700;
      const clamped = Math.min(Math.max(rawProgress, 0), 1);
      setProgress(clamped);
    };

    if (isReduced) {
      setProgress(1);
    } else {
      handleScroll();
      window.addEventListener("scroll", handleScroll, { passive: true });
    }

    window.addEventListener("resize", handleResize);
    
    return () => {
      if (!isReduced) window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  const panelOffset = progress * (panelWidthPx * 1.1);
  const graphScale = 1.08 - (progress * 0.08); // 1.08 to 1.0
  const overlayOpacity = progress * 0.35; // 0 to 0.35
  
  const wordmarkScale = 1.0 + (progress * 0.4); // 1.0 to 1.4
  const wordmarkTracking = -0.02 - (progress * 0.04); // -0.02em to -0.06em
  const spanTranslatePercent = progress * 50; // 0% to 50%

  return (
    <div style={{ minHeight: "100vh" }}>
      <div style={{ height: "200vh" }}>
        <main
        className="sticky top-0 w-full h-screen overflow-hidden"
      >
        {/* Radial veil: darkens the centre and edges so the graph reads over the arcs */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background:
              "radial-gradient(circle at center, rgba(0,0,0,0.35) 0%, transparent 35%, rgba(0,0,0,0.55) 90%)",
            maskImage: HERO_FEATHER,
            WebkitMaskImage: HERO_FEATHER,
          }}
        />

        {/* Hero background: live provider node graph */}
        <div 
          className="absolute inset-0 z-10 transition-transform duration-75 ease-out"
          style={{ transform: `scale(${graphScale})` }}
        >
          <svg
            width="100%"
            height="100%"
            className="absolute inset-0 pointer-events-none"
          >
            {/* Edges — one per provider, connecting to center hub */}
            <defs>
              <radialGradient id="hub-chrome" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="45%" stopColor="#b9bec7" />
                <stop offset="70%" stopColor="#2b2e34" />
                <stop offset="100%" stopColor="#d6dae0" />
              </radialGradient>
              <filter id="node-glow" x="-200%" y="-200%" width="500%" height="500%">
                <feGaussianBlur stdDeviation="4" result="b" />
                <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>
            <g stroke="#ffffff" strokeWidth="1.5" strokeOpacity="0.35">
              {graphNodes.map(n => (
                <line key={`edge-${n.label}`} x1={n.cx} y1={n.cy} x2="50%" y2="50%" />
              ))}
            </g>
            {/* Nodes — colored by individual provider health */}
            {graphNodes.map(n => (
              <circle key={`node-${n.label}`} cx={n.cx} cy={n.cy} r="7" fill={n.fill} stroke="rgba(255,255,255,0.8)" strokeWidth="1" filter="url(#node-glow)" />
            ))}
            {/* Center Hub */}
            <circle cx="50%" cy="50%" r="11" fill="url(#hub-chrome)" stroke="rgba(255,255,255,0.9)" strokeWidth="1" filter="url(#node-glow)" />
          </svg>
        </div>

        {/* Row 7: Duotone Overlay — accent driven by network health */}
        <div 
          className="absolute inset-0 z-15 pointer-events-none mix-blend-color"
          style={{
            backgroundColor: networkAccent,
            opacity: overlayOpacity * 0.7,
            transition: "opacity 75ms ease-out",
            maskImage: HERO_FEATHER,
            WebkitMaskImage: HERO_FEATHER,
          }}
        />

        {/* Two full-height panels, each >50% width, pinned left/right, meeting in center (closed) */}
        <div
          ref={panelRef}
          className="absolute top-0 left-0 h-full z-20 border-r glass-heavy transition-transform duration-75 ease-out"
          style={{
            width: "50.1%",
            borderColor: "rgba(255,255,255,0.28)",
            boxShadow: "inset -1px 0 0 rgba(143,194,255,0.35), 20px 0 60px rgba(0,0,0,0.6)",
            transform: `translateX(-${panelOffset}px)`
          }}
        />
        <div
          className="absolute top-0 right-0 h-full z-20 border-l glass-heavy transition-transform duration-75 ease-out"
          style={{
            width: "50.1%",
            borderColor: "rgba(255,255,255,0.28)",
            boxShadow: "inset 1px 0 0 rgba(255,179,122,0.35), -20px 0 60px rgba(0,0,0,0.6)",
            transform: `translateX(${panelOffset}px)`
          }}
        />

        {/* Wordmark "Sentinel" split into two spans ("Sent" / "inel") layered above the panels */}
        <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
          <h1
            className="text-8xl md:text-[9rem] font-bold transition-transform duration-75 ease-out"
            style={{ 
              fontFamily: "var(--font-space)",
              transform: `scale(${wordmarkScale})`,
              letterSpacing: `${wordmarkTracking}em`
            }}
          >
            <span 
              className="inline-block chrome-text transition-transform duration-75 ease-out"
              style={{ transform: `translateX(-${spanTranslatePercent}%)` }}
            >
              Sent
            </span>
            <span 
              className="inline-block chrome-text transition-transform duration-75 ease-out"
              style={{ transform: `translateX(${spanTranslatePercent}%)` }}
            >
              inel
            </span>
          </h1>
        </div>

        {/* Row 1: Hero Corner Metadata */}
        <div className="absolute bottom-6 left-6 z-40 flex flex-col gap-1 font-space text-sm tracking-wide pointer-events-auto glass-panel rounded-2xl px-4 py-3">
          <div className="text-ink flex items-center gap-2">
            <span className="w-2 h-2 rounded-full animate-pulse-live" style={{ backgroundColor: networkAccent, boxShadow: `0 0 10px ${networkAccent}` }} />
            {relayLoading || !relayData?.window ? "--" : relayData.filteringShare}% via Filtering Relays
          </div>
          <div className="text-ink2 text-xs opacity-80">
            Last updated: {lastSuccessAt ? new Date(lastSuccessAt).toLocaleTimeString() : "waiting..."}
          </div>
        </div>
      </main>
    </div>

      {/* New Section Below Hero */}
      <section className="flex flex-col items-center justify-center py-32 px-6 text-center font-sora min-h-screen">
        <h2 
          className="uppercase tracking-[0.3em] text-sm font-semibold mb-8 text-legible"
          style={{ color: "var(--ink2)" }}
        >
          Censorship Resistance, Observed
        </h2>
        
        <p 
          className="mx-auto leading-tight text-legible"
          style={{ 
            maxWidth: "22ch", 
            fontSize: "clamp(24px, 3.6vw, 52px)",
            color: "var(--ink)"
          }}
        >
          The original cypherpunk vision of a credibly neutral network is <span className="sheen-text" style={{ textShadow: "none" }}>still true</span>.
        </p>

        {/* Row 2: Compliant-relay-share numeral — wired to useRelayStatus */}
        <div 
          className="mt-16 font-plex font-bold tracking-tighter leading-none chrome-text"
          style={{
            fontSize: "clamp(80px, 15vw, 240px)",
          }}
        >
          {relayLoading || !relayData?.window ? "--%" : `${relayData.filteringShare}%`}
        </div>
        <p className="mt-4 max-w-md text-sm text-legible" style={{ color: "var(--ink2)" }}>
          {relayData?.window
            ? `of the last ${relayData.totalBlocks} Ethereum blocks reached the chain through a relay that filters OFAC-sanctioned transactions`
            : "of recent blocks went through an OFAC-filtering relay"}
        </p>

        {/* Block Number History Chart */}
        <div className="w-full max-w-4xl mx-auto mt-16 glass-panel rounded-3xl px-6 pt-6 pb-4">
          <h3
            className="text-center uppercase tracking-[0.3em] text-xs font-semibold mb-6"
            style={{ color: "var(--ink2)" }}
          >
            Block Number History
          </h3>
          {blockHistory.length < 2 ? (
            <div
              className="flex items-center justify-center h-[260px] font-sora text-sm italic"
              style={{ color: "var(--ink2)" }}
            >
              Collecting data… ({blockHistory.length}/2 polls minimum)
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={blockHistory}>
                <XAxis
                  dataKey="time"
                  tick={{ fill: "var(--ink2)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  domain={["dataMin - 2", "dataMax + 2"]}
                  tick={{ fill: "var(--ink2)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) => v.toLocaleString()}
                  width={90}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: "rgba(10,11,15,0.8)", backdropFilter: "blur(12px)", border: "1px solid rgba(255,255,255,0.18)", borderRadius: "12px", fontSize: "12px", color: "var(--ink)" }}
                  labelStyle={{ color: "var(--ink2)" }}
                  itemStyle={{ fontSize: "12px" }}
                />
                <Legend 
                  wrapperStyle={{ fontSize: "12px", paddingTop: "20px", color: "var(--ink2)" }}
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
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* New Section: Two columns, stacked cards */}
      <section className="min-h-screen py-32 px-6 lg:px-12 grid grid-cols-1 md:grid-cols-2 gap-12 max-w-7xl mx-auto">
        {/* Left Column */}
        <div className="flex flex-col justify-center gap-16">
          <div className="flex flex-col gap-4 glass-panel rounded-3xl p-6">
            <h3 className="font-space text-2xl font-bold chrome-soft self-start">Relay Roster</h3>
            <RelayRoster data={relayData?.relays ?? []} />
          </div>
          <div className="flex flex-col gap-4 glass-panel rounded-3xl p-6">
            <h3 className="font-space text-2xl font-bold chrome-soft self-start">Divergence Log</h3>
            <DivergenceLog data={divergenceEvents} />
          </div>
        </div>
        
        {/* Right Column: Stacked Cards */}
        <div 
          ref={deckRef}
          className="relative flex items-center justify-center min-h-[500px]"
          style={{ touchAction: "pan-y", outline: "none" }}
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          {deck.map((provider, i) => {
            const isTop = i === 0;
            let x = i * 6;
            let y = i * -6;
            let rot = i * 2;
            let scale = 1;
            let z = deck.length - i;
            let transition = "transform 200ms ease-out";

            if (isTop) {
              if (isDragging) {
                transition = "none";
                x = dx;
                y = 0;
                rot = dx * 0.05;
                scale = 1 + Math.min(Math.abs(dx) / 2000, 0.05);
              } else if (animatingSwipe !== null) {
                transition = "transform 300ms ease-out";
                x = dx;
                y = -20;
                rot = dx * 0.05;
                scale = 1 + Math.min(Math.abs(dx) / 2000, 0.05);
              } else {
                x = 0;
                y = 0;
                rot = 0;
              }
            }

            return (
              <div 
                key={provider.id}
                onPointerDown={isTop && !reducedMotion ? handlePointerDown : undefined}
                onPointerMove={isTop && !reducedMotion ? handlePointerMove : undefined}
                onPointerUp={isTop && !reducedMotion ? handlePointerUp : undefined}
                onPointerCancel={isTop && !reducedMotion ? handlePointerUp : undefined}
                className="absolute w-64 h-80 rounded-3xl flex flex-col items-center justify-center p-6 text-ink2 font-sora glass-panel"
                style={{
                  background:
                    "linear-gradient(155deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.03) 40%, rgba(0,0,0,0.2) 100%), rgba(9,10,13,0.92)",
                  transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${scale})`,
                  zIndex: z,
                  transition: reducedMotion ? "none" : transition,
                  cursor: isTop && !reducedMotion ? (isDragging ? "grabbing" : "grab") : "default",
                  userSelect: "none"
                }}
              >
                <div className="flex items-center gap-2 mb-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: HEALTH_COLOR_MAP[provider.health], boxShadow: `0 0 10px ${HEALTH_COLOR_MAP[provider.health]}` }}
                  />
                  <span className="font-space font-semibold text-lg chrome-soft">
                    {provider.id}
                  </span>
                </div>
                <div className="text-xs opacity-70 uppercase tracking-widest mb-1"
                  style={{ color: HEALTH_COLOR_MAP[provider.health] }}
                >
                  {provider.health}
                </div>
                <div className="text-xs text-ink2 font-plex mt-auto flex flex-col gap-1">
                  <span>{provider.latencyMs}ms latency</span>
                  {provider.blockNumber && (
                    <span>Block {Number(provider.blockNumber).toLocaleString()}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function RelayRoster({ data }: { data: import("@/lib/useRelayStatus").RelayResultWire[] }) {
  if (!data || data.length === 0) {
    return (
      <div className="w-full border-t border-b border-white/10 py-8 flex items-center justify-center text-ink2 font-sora text-sm italic">
        no relays loaded yet
      </div>
    );
  }
  
  return (
    <div className="w-full flex flex-col">
      {data.map(relay => (
        <div
          key={relay.relayName}
          className="flex items-center justify-between py-3 font-sora text-sm"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}
        >
          <div className="flex items-center gap-3">
            <span
              className="text-xs uppercase tracking-widest font-medium px-2 py-0.5 rounded"
              style={{
                color: relay.filtering ? "var(--degraded-lp)" : "var(--healthy-lp)",
                backgroundColor: relay.filtering
                  ? "rgba(251,191,36,0.1)"
                  : "rgba(52,211,153,0.1)",
              }}
            >
              {relay.filtering ? "Filtering" : "Neutral"}
            </span>
            <span style={{ color: "var(--ink)" }}>{relay.relayName}</span>
          </div>
          <span className="font-plex tabular-nums" style={{ color: "var(--ink2)" }}>
            {relay.delivered}
          </span>
        </div>
      ))}
    </div>
  );
}

function DivergenceLog({ data }: { data: DivergenceEvent[] }) {
  return (
    <div className="w-full font-sora text-sm">
      <div className="grid grid-cols-4 gap-4 border-b border-white/10 pb-3 mb-4 text-xs tracking-widest text-ink2 uppercase">
        <div>Time</div>
        <div>Provider</div>
        <div>Event</div>
        <div className="text-right">Ago</div>
      </div>
      
      {(!data || data.length === 0) ? (
        <div className="py-8 text-center text-ink2 italic">
          No divergence detected yet this session — the network is behaving.
        </div>
      ) : (
        <div className="flex flex-col">
          {data.map((evt, i) => (
            <div
              key={`${evt.providerName}-${evt.timestamp}-${i}`}
              className="grid grid-cols-4 gap-4 py-2.5 text-sm"
              style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}
            >
              <div className="font-plex tabular-nums" style={{ color: "var(--ink2)" }}>
                {new Date(evt.timestamp).toLocaleTimeString()}
              </div>
              <div style={{ color: "var(--ink)" }}>{evt.providerName}</div>
              <div style={{ color: HEALTH_COLOR_MAP[evt.to] }}>
                {evt.from} → {evt.to}
              </div>
              <div className="text-right font-plex tabular-nums" style={{ color: "var(--ink2)" }}>
                {Math.round((Date.now() - evt.timestamp) / 1000)}s
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
