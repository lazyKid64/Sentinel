"use client";

import { useEffect, useState, useRef } from "react";

const providers = [
  { id: "placeholder-1" },
  { id: "placeholder-2" },
  { id: "placeholder-3" },
];

export default function HeroTestPage() {
  const [reducedMotion, setReducedMotion] = useState(false);

  // --- Scroll State ---
  const [progress, setProgress] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelWidthPx, setPanelWidthPx] = useState(0);

  // --- Deck Drag State ---
  const [deck, setDeck] = useState(providers);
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
      console.log(`[Scroll Verify] scrollY: ${scrollY}px -> progress: ${clamped}`);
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
    <div style={{ backgroundColor: "var(--ground)", minHeight: "100vh" }}>
      <div style={{ height: "200vh" }}>
        <main
        className="sticky top-0 w-full h-screen overflow-hidden"
        style={{ backgroundColor: "var(--ground)" }}
      >
        {/* Radial veil div behind the graph, --ground to transparent */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background:
              "radial-gradient(circle at center, transparent 0%, var(--ground) 80%)",
          }}
        />

        {/* placeholder graph — replace with live data in a later prompt */}
        <div 
          className="absolute inset-0 z-10 transition-transform duration-75 ease-out"
          style={{ transform: `scale(${graphScale})` }}
        >
          <svg
            width="100%"
            height="100%"
            className="absolute inset-0 pointer-events-none"
          >
            {/* Edges */}
            <g stroke="var(--ink)" strokeWidth="2" strokeOpacity="0.15">
              <line x1="25%" y1="25%" x2="50%" y2="50%" />
              <line x1="75%" y1="25%" x2="50%" y2="50%" />
              <line x1="25%" y1="75%" x2="50%" y2="50%" />
              <line x1="75%" y1="75%" x2="50%" y2="50%" />
            </g>
            {/* Nodes */}
            <g fill="var(--violet)">
              <circle cx="25%" cy="25%" r="6" />
              <circle cx="75%" cy="25%" r="6" />
              <circle cx="25%" cy="75%" r="6" />
              <circle cx="75%" cy="75%" r="6" />
            </g>
            {/* Center Hub */}
            <circle cx="50%" cy="50%" r="8" fill="var(--ink)" />
          </svg>
        </div>

        {/* Duotone Overlay (opacity interpolates 0 -> 0.35) */}
        <div 
          className="absolute inset-0 z-15 pointer-events-none mix-blend-color"
          style={{
            backgroundColor: "var(--violet)",
            opacity: overlayOpacity,
            transition: "opacity 75ms ease-out"
          }}
        />

        {/* Two full-height panels, each >50% width, pinned left/right, meeting in center (closed) */}
        <div
          ref={panelRef}
          className="absolute top-0 left-0 h-full z-20 border-r transition-transform duration-75 ease-out"
          style={{
            width: "50.1%",
            backgroundColor: "var(--ground2)",
            borderColor: "var(--hairline)",
            transform: `translateX(-${panelOffset}px)`
          }}
        />
        <div
          className="absolute top-0 right-0 h-full z-20 border-l transition-transform duration-75 ease-out"
          style={{
            width: "50.1%",
            backgroundColor: "var(--ground2)",
            borderColor: "var(--hairline)",
            transform: `translateX(${panelOffset}px)`
          }}
        />

        {/* Wordmark "Sentinel" split into two spans ("Sent" / "inel") layered above the panels */}
        <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
          <h1
            className="text-8xl md:text-[9rem] font-bold transition-transform duration-75 ease-out"
            style={{ 
              fontFamily: "var(--font-space)", 
              color: "var(--ink)",
              transform: `scale(${wordmarkScale})`,
              letterSpacing: `${wordmarkTracking}em`
            }}
          >
            <span 
              className="inline-block transition-transform duration-75 ease-out"
              style={{ transform: `translateX(-${spanTranslatePercent}%)` }}
            >
              Sent
            </span>
            <span 
              className="inline-block transition-transform duration-75 ease-out"
              style={{ transform: `translateX(${spanTranslatePercent}%)` }}
            >
              inel
            </span>
          </h1>
        </div>
      </main>
    </div>

      {/* New Section Below Hero */}
      <section className="flex flex-col items-center justify-center py-32 px-6 text-center font-sora min-h-screen">
        <h2 
          className="uppercase tracking-widest text-sm font-semibold mb-8"
          style={{ color: "var(--ink2)" }}
        >
          Censorship Resistance, Observed
        </h2>
        
        <p 
          className="mx-auto leading-tight"
          style={{ 
            maxWidth: "22ch", 
            fontSize: "clamp(24px, 3.6vw, 52px)",
            color: "var(--ink)"
          }}
        >
          The original cypherpunk vision of a credibly neutral network is <span style={{ color: "var(--violet)" }}>still true</span>.
        </p>

        {/* wire to real compliant-relay-share data in the API-integration prompt */}
        <div 
          className="mt-16 font-plex font-bold tracking-tighter"
          style={{
            fontSize: "clamp(80px, 15vw, 240px)",
            color: "transparent",
            WebkitTextStroke: "1px var(--violet)",
          }}
        >
          --%
        </div>
      </section>

      {/* New Section: Two columns, stacked cards */}
      <section className="min-h-screen py-32 px-6 lg:px-12 grid grid-cols-1 md:grid-cols-2 gap-12 max-w-7xl mx-auto">
        {/* Left Column */}
        <div className="flex flex-col justify-center gap-16">
          <div className="flex flex-col gap-4">
            <h3 className="font-space text-2xl font-bold text-ink">Relay Roster</h3>
            <RelayRoster data={[]} />
          </div>
          <div className="flex flex-col gap-4">
            <h3 className="font-space text-2xl font-bold text-ink">Divergence Log</h3>
            <DivergenceLog data={[]} />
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
                className="absolute w-64 h-80 rounded-2xl flex flex-col items-center justify-center p-6 text-ink2 font-sora shadow-2xl"
                style={{
                  backgroundColor: "var(--ground2)",
                  border: "1px solid var(--hairline)",
                  transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${scale})`,
                  zIndex: z,
                  transition: reducedMotion ? "none" : transition,
                  cursor: isTop && !reducedMotion ? (isDragging ? "grabbing" : "grab") : "default",
                  userSelect: "none"
                }}
              >
                <div className="font-space font-semibold text-lg text-ink mb-2">
                  {provider.id}
                </div>
                <div className="text-xs opacity-50 uppercase tracking-widest">
                  Awaiting Data
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function RelayRoster({ data }: { data: any[] }) {
  if (!data || data.length === 0) {
    return (
      <div className="w-full border-t border-b border-hairline py-8 flex items-center justify-center text-ink2 font-sora text-sm italic">
        no relays loaded yet
      </div>
    );
  }
  
  // Real rows added in integration prompt
  return (
    <div className="w-full flex flex-col">
      {/* hairline rows: label, name, right-aligned count */}
    </div>
  );
}

function DivergenceLog({ data }: { data: any[] }) {
  return (
    <div className="w-full font-sora text-sm">
      <div className="grid grid-cols-4 gap-4 border-b border-hairline pb-3 mb-4 text-xs tracking-widest text-ink2 uppercase">
        <div>Time</div>
        <div>Provider</div>
        <div>Event</div>
        <div className="text-right">Duration</div>
      </div>
      
      {(!data || data.length === 0) ? (
        <div className="py-8 text-center text-ink2 italic">
          No divergence detected yet this session — the network is behaving.
        </div>
      ) : (
        <div className="flex flex-col">
          {/* Real rows added in integration prompt */}
        </div>
      )}
    </div>
  );
}
