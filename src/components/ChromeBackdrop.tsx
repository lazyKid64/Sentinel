"use client";

// ---------------------------------------------------------------------------
// ChromeBackdrop — the app-wide animated background.
//
// Renders <ChromeArcs> fixed behind every page, plus a soft scrim so glass
// panels and text stay legible on top of the bright streaks.
//
// ChromeArcs only reacts to pointer events on its own root, but here it sits
// *behind* the page content, so it never receives them.  We forward window
// pointer movement to it as synthetic events so the light still follows the
// cursor across the whole UI.
// ---------------------------------------------------------------------------

import { useEffect, useRef } from "react";
import { ChromeArcs } from "@/components/ui/chrome-arcs";

export default function ChromeBackdrop() {
  // Wrapper ref — ChromeArcs' own root is its first child.  (We don't pass a
  // ref to ChromeArcs itself: in React 19 `ref` is a plain prop and would
  // replace the component's internal root ref via its `...props` spread.)
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const arcsRoot = () => wrapRef.current?.firstElementChild ?? null;
    let forwarding = false;

    const forward = (e: PointerEvent) => {
      const el = arcsRoot();
      if (!el || forwarding) return;
      forwarding = true;
      el.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: e.clientX,
          clientY: e.clientY,
          bubbles: true,
        }),
      );
      forwarding = false;
    };

    // Cursor left the window: let the light spring back to rest.
    const leave = () => {
      const el = arcsRoot();
      if (!el) return;
      el.dispatchEvent(
        new PointerEvent("pointerout", { bubbles: true, relatedTarget: null }),
      );
    };

    window.addEventListener("pointermove", forward, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", forward);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <>
      <div ref={wrapRef} aria-hidden="true" className="fixed inset-0 z-0">
        <ChromeArcs intensity={0.95} />
      </div>
      {/* Legibility scrim: darkens the edges and the lower half a touch. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            "radial-gradient(120% 90% at 35% 30%, transparent 0%, rgba(0,0,0,0.28) 60%, rgba(0,0,0,0.6) 100%)," +
            "linear-gradient(to bottom, rgba(0,0,0,0.05) 0%, rgba(0,0,0,0.35) 100%)",
        }}
      />
    </>
  );
}
