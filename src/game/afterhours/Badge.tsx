import type { Tier } from "@/content/afterhours";

/**
 * The "Night shift" badge: a small medallion, bronze, silver or gold. Cosmetic only. Pure SVG and no game imports, so
 * the learner home and the end report can both draw it.
 */
const METAL: Record<Tier, { a: string; b: string; ink: string }> = {
  bronze: { a: "#e2a874", b: "#8a5530", ink: "#2b170a" },
  silver: { a: "#eef1f5", b: "#8c96a3", ink: "#1d232b" },
  gold: { a: "#ffe39a", b: "#b9862e", ink: "#2d1f05" },
};

export function NightShiftBadge({ tier, size = 56, dim = false }: { tier: Tier | null; size?: number; dim?: boolean }) {
  const m = tier ? METAL[tier] : { a: "#3a3d44", b: "#202328", ink: "#8f8b82" };
  const id = `ns-${tier ?? "none"}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={tier ? `Night shift badge: ${tier}` : "Night shift badge: not earned yet"} style={{ opacity: dim ? 0.55 : 1, flexShrink: 0 }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m.a} />
          <stop offset="1" stopColor={m.b} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill={`url(#${id})`} />
      <circle cx="32" cy="32" r="24.5" fill="none" stroke={m.ink} strokeOpacity="0.45" strokeWidth="1.5" />
      {/* a crescent moon over a tower with one lit window */}
      <path d="M38.5 14.5a9 9 0 1 0 6.8 13.2 7.2 7.2 0 1 1-6.8-13.2z" fill={m.ink} fillOpacity="0.85" />
      <rect x="20" y="27" width="11" height="22" rx="1" fill={m.ink} fillOpacity="0.85" />
      <rect x="23.2" y="31" width="4.6" height="3.6" fill={m.a} />
      <rect x="23.2" y="38" width="4.6" height="3.6" fill={m.ink} fillOpacity="0.4" />
      <path d="M14 49h36" stroke={m.ink} strokeOpacity="0.85" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
