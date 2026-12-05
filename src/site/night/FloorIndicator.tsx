import { useEffect, useRef, useState } from "react";

// Scroll is the elevator. The top of every page is floor 14, where the night shift works; the bottom is the lobby,
// end of shift. Like a lot of real towers, there's no 13th floor.
const FLOORS = ["14", "12", "11", "10", "9", "8", "7", "6", "5", "4", "3", "2", "L"];

/**
 * The game's elevator readout, in the site header: the floor ticks as the page scrolls and the arrow shows which way
 * you're going. Decorative (aria-hidden): it says nothing the page doesn't. The server and the first client render
 * both show floor 14, standing still, so hydration always matches; the real floor is set after mount.
 */
export function FloorIndicator() {
  const [floor, setFloor] = useState(0);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  const prev = useRef(0);
  useEffect(() => {
    let raf = 0;
    let last = window.scrollY;
    let idle = 0;
    const read = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      const i = Math.round(p * (FLOORS.length - 1));
      if (i !== prev.current) {
        prev.current = i;
        setFloor(i);
      }
      const y = window.scrollY;
      if (Math.abs(y - last) > 2) {
        // scrolling down the page = the car going down
        setDir(y > last ? "down" : "up");
        window.clearTimeout(idle);
        idle = window.setTimeout(() => setDir(null), 700);
      }
      last = y;
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    setDir(null);
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(idle);
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);
  return (
    <span className="floor-ind" data-dir={dir ?? ""} aria-hidden="true">
      <span className="floor-arrows">
        <svg viewBox="0 0 10 8" className="fa-up">
          <path d="M5 0L10 8H0z" />
        </svg>
        <svg viewBox="0 0 10 8" className="fa-down">
          <path d="M5 8L0 0h10z" />
        </svg>
      </span>
      <span className="floor-num">
        <span key={floor} className="floor-digit" data-dir={dir ?? ""}>
          {FLOORS[floor]}
        </span>
      </span>
    </span>
  );
}
