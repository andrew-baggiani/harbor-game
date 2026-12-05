import { Clue } from "@/site/quest/QuestHud";

/** A deterministic, decorative QR-like grid (not a real code: nothing to scan). */
const N = 15;
const CELLS = Array.from({ length: N * N }, (_, k) => {
  const x = k % N;
  const y = Math.floor(k / N);
  const finder = (a: number, b: number) => x >= a && x < a + 5 && y >= b && y < b + 5;
  if (finder(0, 0) || finder(10, 0) || finder(0, 10)) {
    const fx = x >= 10 ? x - 10 : x;
    const fy = y >= 10 ? y - 10 : y;
    return fx === 0 || fx === 4 || fy === 0 || fy === 4 || (fx === 2 && fy === 2);
  }
  return ((Math.imul(k + 3, 2654435761) >>> 7) & 3) === 0;
});

/** A "pay parking" sticker slapped on a sign: the pricing page's hidden red flag. */
export function QrSticker({ className = "" }: { className?: string }) {
  return (
    <Clue id="qr" label="A pay-for-parking QR sticker" className={`qr-sticker ${className}`}>
      <span className="qr-sign" aria-hidden="true">
        <span className="qr-p">P</span>
        <span className="qr-paper">
          <span className="qr-label">Pay parking</span>
          <svg viewBox={`0 0 ${N} ${N}`} className="qr-grid" shapeRendering="crispEdges">
            {CELLS.map((on, k) => (on ? <rect key={k} x={k % N} y={Math.floor(k / N)} width="1" height="1" /> : null))}
          </svg>
          <span className="qr-label">Scan to pay</span>
        </span>
      </span>
    </Clue>
  );
}
