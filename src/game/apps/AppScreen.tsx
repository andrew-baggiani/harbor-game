import { useEffect, useRef, useState } from "react";
import { DesktopScreen } from "@/game/apps/Desktop";
import { PhoneScreen } from "@/game/apps/Phone";
import type { Screen } from "@/game/apps/types";

/** Design sizes. Everything is drawn at this size and scaled to fit, so it looks the same everywhere. */
export const SIZE = { desktop: { w: 1280, h: 800 }, phone: { w: 390, h: 844 } } as const;

/** Draws a screen at its design size, scaled to the width (and max height) of its container. */
export function AppScreen({ screen, maxHeight, className = "" }: { screen: Screen; maxHeight?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const size = SIZE[screen.kind];
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      let s = w / size.w;
      if (maxHeight) s = Math.min(s, maxHeight / size.h);
      setScale(s);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [size.w, size.h, maxHeight]);
  return (
    <div ref={box} className={`w-full ${className}`}>
      <div
        className={`mx-auto overflow-hidden ${screen.kind === "phone" ? "rounded-[28px] border-[6px] border-[#1c1c1e]" : "rounded-lg"} shadow-2xl`}
        style={{ width: size.w * scale + (screen.kind === "phone" ? 12 : 0), height: size.h * scale + (screen.kind === "phone" ? 12 : 0) }}
      >
        <div style={{ width: size.w, height: size.h, transform: `scale(${scale})`, transformOrigin: "top left" }} aria-hidden={scale === 0}>
          {screen.kind === "desktop" ? <DesktopScreen ui={screen.ui} /> : <PhoneScreen ui={screen.ui} />}
        </div>
      </div>
    </div>
  );
}

/** Unscaled, for the texture renderer: exactly the design size, no frame. */
export function RawScreen({ screen }: { screen: Screen }) {
  const size = SIZE[screen.kind];
  return (
    <div id="screen" style={{ width: size.w, height: size.h, overflow: "hidden" }}>
      {screen.kind === "desktop" ? <DesktopScreen ui={screen.ui} /> : <PhoneScreen ui={screen.ui} />}
    </div>
  );
}
