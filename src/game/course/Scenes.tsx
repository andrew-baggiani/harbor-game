// Monday's conversations sit under a 3D close-up in the game. In the click-through they sit under one of these:
// a simple drawing of the place and who's there. SVG, 640 x 360, nothing that gives the answer away.

type Kind = "door" | "usb" | "wire" | "updates" | "cleandesk";

const NIGHT = "#0f1520";

function Person({ x, y, s = 1, coat = "#2b3d55", skin = "#c99a74", hair = "#2a1d14", hold }: { x: number; y: number; s?: number; coat?: string; skin?: string; hair?: string; hold?: "box" | "phone" }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-46 160 C-46 80 -30 60 0 60 C30 60 46 80 46 160 Z" fill={coat} />
      <rect x="-10" y="44" width="20" height="22" fill={skin} />
      <ellipse cx="0" cy="22" rx="24" ry="28" fill={skin} />
      <path d="M-25 18 C-25 -8 25 -8 25 18 C18 4 -18 4 -25 18 Z" fill={hair} />
      {hold === "box" && <rect x="-40" y="88" width="80" height="56" rx="4" fill="#b98b55" stroke="#8a6438" strokeWidth="3" />}
      {hold === "phone" && <rect x="22" y="70" width="14" height="26" rx="3" fill="#111" transform="rotate(-20 29 83)" />}
    </g>
  );
}

export function Scene({ kind }: { kind: Kind }) {
  return (
    <svg viewBox="0 0 640 360" className="mx-auto block h-auto max-h-[46dvh] w-full rounded-xl border border-white/10" role="img" aria-hidden="true">
      {kind === "door" && (
        <>
          <rect width="640" height="360" fill={NIGHT} />
          <rect x="120" y="40" width="400" height="320" fill="#1c2636" />
          <rect x="140" y="60" width="175" height="300" fill="#26354b" stroke="#55657d" strokeWidth="4" />
          <rect x="325" y="60" width="175" height="300" fill="#26354b" stroke="#55657d" strokeWidth="4" />
          <rect x="300" y="180" width="10" height="60" rx="4" fill="#9aa6b8" />
          <rect x="330" y="180" width="10" height="60" rx="4" fill="#9aa6b8" />
          <rect x="520" y="170" width="26" height="40" rx="3" fill="#2d3a4c" stroke="#d9534f" strokeWidth="2" />
          <circle cx="533" cy="182" r="4" fill="#d9534f" />
          <g stroke="#c9d4e2" strokeOpacity="0.3" strokeWidth="1.5">
            {Array.from({ length: 40 }, (_, i) => (
              <line key={i} x1={(i * 97) % 640} y1={(i * 53) % 360} x2={((i * 97) % 640) - 5} y2={((i * 53) % 360) + 20} />
            ))}
          </g>
          <Person x={420} y={170} s={1.15} coat="#d4ff3f" hold="box" />
          <text x="40" y="340" fill="#8b98ab" fontSize="16" fontFamily="system-ui">Harbor Tower · north doors · 21:08</text>
        </>
      )}
      {kind === "usb" && (
        <>
          <rect width="640" height="360" fill="#1a1f27" />
          <rect x="0" y="230" width="640" height="130" fill="#3a3f47" />
          <rect x="0" y="222" width="640" height="12" fill="#55606d" />
          <rect x="70" y="120" width="190" height="110" rx="6" fill="#20252d" stroke="#59626e" strokeWidth="4" />
          <rect x="82" y="132" width="166" height="86" fill="#3b6ea8" />
          <path d="M40 230 L290 230 L270 246 L60 246 Z" fill="#2a2f36" />
          <rect x="380" y="196" width="70" height="26" rx="5" fill="#e8e8e8" />
          <rect x="450" y="202" width="20" height="14" fill="#b0b5bb" />
          <rect x="388" y="200" width="54" height="18" fill="#fff" />
          <text x="415" y="213" textAnchor="middle" fill="#333" fontSize="9" fontFamily="'Comic Sans MS', cursive">Salary review</text>
          <rect x="520" y="140" width="50" height="82" rx="6" fill="#6b4b33" />
          <text x="40" y="340" fill="#8b98ab" fontSize="16" fontFamily="system-ui">Floor 14 · break counter · 21:40</text>
        </>
      )}
      {kind === "wire" && (
        <>
          <rect width="640" height="360" fill="#1b2029" />
          <rect x="70" y="50" width="200" height="290" fill="#7d8794" />
          <line x1="170" y1="50" x2="170" y2="340" stroke="#5f6874" strokeWidth="4" />
          <rect x="285" y="150" width="20" height="40" rx="4" fill="#2b313a" />
          <circle cx="295" cy="162" r="5" fill="#f0c674" />
          <rect x="110" y="20" width="120" height="24" rx="4" fill="#0b0d10" />
          <text x="170" y="37" textAnchor="middle" fill="#ffb347" fontSize="14" fontFamily="monospace">14</text>
          <Person x={440} y={150} s={1.2} coat="#6e2438" skin="#b98d68" hold="phone" />
          <text x="40" y="340" fill="#8b98ab" fontSize="16" fontFamily="system-ui">Floor 14 · elevator lobby · 22:05</text>
        </>
      )}
      {kind === "updates" && (
        <>
          <rect width="640" height="360" fill="#171c24" />
          <rect x="0" y="250" width="640" height="110" fill="#5a4636" />
          <rect x="170" y="70" width="300" height="180" rx="10" fill="#22262d" stroke="#4a5260" strokeWidth="5" />
          <rect x="185" y="85" width="270" height="150" fill="#f3f3f3" />
          <rect x="200" y="104" width="240" height="40" rx="4" fill="#fde7e9" stroke="#d13438" strokeWidth="2" />
          <text x="320" y="129" textAnchor="middle" fill="#8a1c1c" fontSize="15" fontFamily="system-ui">Updates failed</text>
          <rect x="200" y="156" width="160" height="10" rx="3" fill="#d0d0d0" />
          <rect x="200" y="174" width="120" height="10" rx="3" fill="#d0d0d0" />
          <path d="M140 250 L500 250 L520 270 L120 270 Z" fill="#2e333b" />
          <rect x="520" y="200" width="70" height="50" rx="4" fill="#f4f1ea" />
          <text x="555" y="230" textAnchor="middle" fill="#333" fontSize="12" fontFamily="system-ui">14-08</text>
          <text x="40" y="340" fill="#d9cbb5" fontSize="16" fontFamily="system-ui">Floor 14 · hot desk 14-08 · loaner laptop</text>
        </>
      )}
      {kind === "cleandesk" && (
        <>
          <rect width="640" height="360" fill="#141922" />
          <rect x="0" y="240" width="640" height="120" fill="#4a3a2d" />
          <rect x="200" y="70" width="240" height="150" rx="8" fill="#20252d" stroke="#4a5260" strokeWidth="5" />
          <rect x="212" y="82" width="216" height="126" fill="#e9eef5" />
          <rect x="226" y="96" width="120" height="10" rx="3" fill="#0f6cbd" />
          <rect x="226" y="116" width="180" height="8" rx="3" fill="#c9d1dc" />
          <rect x="226" y="132" width="160" height="8" rx="3" fill="#c9d1dc" />
          <rect x="430" y="190" width="40" height="36" fill="#ffe066" transform="rotate(8 450 208)" />
          <rect x="300" y="220" width="40" height="22" fill="#2a2f36" />
          <rect x="60" y="170" width="110" height="70" rx="6" fill="#d9d9d9" />
          <rect x="70" y="150" width="90" height="30" fill="#f4f1ea" />
          <rect x="74" y="140" width="82" height="24" fill="#fbfaf6" />
          <text x="40" y="340" fill="#d9cbb5" fontSize="16" fontFamily="system-ui">Floor 14 · your desk · end of shift</text>
        </>
      )}
    </svg>
  );
}
