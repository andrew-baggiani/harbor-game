import { forwardAddress, hasProcedures, helpdeskShort, type Playbook } from "@/content/playbook";

// Canvas art for the playbook props on floor 14 (FloorDetail.tsx): the sticker on your monitor and the two posters,
// by the elevators and in the kitchen. Drawn once when the floor loads. Text only: values are already plain text,
// and fillText can't run markup. URLs are written out, never links. With an empty playbook the props show the
// floor's own generic wording (Harbor's ext 4100), so nothing reads blank.

const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";

/** Shrinks the font until the text fits the width (down to a floor), then truncates with an ellipsis. */
function fit(g: CanvasRenderingContext2D, text: string, max: number, size: number, weight = "600", min = 12): number {
  let s = size;
  g.font = `${weight} ${s}px ${SANS}`;
  while (s > min && g.measureText(text).width > max) {
    s -= 1;
    g.font = `${weight} ${s}px ${SANS}`;
  }
  return s;
}

function clip(g: CanvasRenderingContext2D, text: string, max: number): string {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

/** Word-wraps into at most `lines` lines; the last one truncates. Returns the y after the last line. */
function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number, lines: number): number {
  const words = text.split(" ");
  let line = "";
  let n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (g.measureText(test).width > max && line) {
      n += 1;
      if (n === lines) {
        g.fillText(clip(g, `${line} ${words.slice(i).join(" ")}`, max), x, y);
        return y + lh;
      }
      g.fillText(line, x, y);
      y += lh;
      line = words[i];
    } else line = test;
  }
  if (line) {
    g.fillText(clip(g, line, max), x, y);
    y += lh;
  }
  return y;
}

/** The sticker on your monitor's bezel: who IT is and the number to call. */
export function drawMonitorSticker(g: CanvasRenderingContext2D, pb: Playbook) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = "#fbf8ef";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#b3261e";
  g.fillRect(0, 0, W, H * 0.3);
  g.fillStyle = "#ffffff";
  g.textBaseline = "middle";
  fit(g, "IT HELP", W - 24, Math.round(H * 0.2), "800", 10);
  g.fillText("IT HELP", 12, H * 0.155);
  const name = pb.helpdeskName || (pb.helpdeskPhone ? "Helpdesk" : "IT help desk");
  const phone = pb.helpdeskPhone || (pb.helpdeskName ? pb.helpdeskEmail : "") || (hasProcedures(pb) ? "" : "ext 4100");
  g.fillStyle = "#1b1d22";
  fit(g, name, W - 24, Math.round(H * 0.24), "700", 12);
  g.fillText(clip(g, name, W - 24), 12, H * 0.48);
  if (phone) {
    g.fillStyle = "#111";
    fit(g, phone, W - 24, Math.round(H * 0.3), "800", 12);
    g.fillText(clip(g, phone, W - 24), 12, H * 0.78);
  }
  g.strokeStyle = "rgba(0,0,0,0.12)";
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, W - 3, H - 3);
}

type Row = { k: string; v: string };

/** What the posters say: the company's own rules, or the floor's generic ones. */
export function posterRows(pb: Playbook): { title: string; sub: string; rows: Row[]; call: string; after: string; portal: string } {
  const generic = !hasProcedures(pb);
  const report =
    pb.phishMethod === "forward" && forwardAddress(pb)
      ? `Forward it to ${forwardAddress(pb)}`
      : pb.phishMethod === "call" && (pb.helpdeskPhone || pb.helpdeskName)
        ? `Call ${helpdeskShort(pb) || "the helpdesk"}`
        : pb.phishMethod === "button"
          ? "Use the Report button in Outlook or Gmail"
          : "Use the Report button. Don't reply, don't click";
  const rows: Row[] = [
    { k: "Odd email?", v: report },
    { k: "Payment or bank change?", v: pb.paymentRule || "Call them back on the number already on file" },
    { k: "Visitors", v: pb.visitorRule || "Everyone badges in. No holding doors" },
  ];
  const call = helpdeskShort(pb) || (generic ? "IT help desk · ext 4100" : pb.helpdeskEmail);
  const after = [pb.afterHoursName || (pb.afterHoursPhone ? "After hours" : ""), pb.afterHoursPhone].filter(Boolean).join(" · ");
  return {
    title: "HOW WE DO IT HERE",
    sub: pb.companyName && !generic ? `${pb.companyName} · security playbook` : "Security on floor 14",
    rows,
    call,
    after: after ? `After hours: ${after}` : "",
    portal: pb.helpdeskPortal ? pb.helpdeskPortal.replace(/^https:\/\//, "") : "",
  };
}

/** A portrait poster (by the elevators and in the kitchen). */
export function drawPlaybookPoster(g: CanvasRenderingContext2D, pb: Playbook) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  const p = posterRows(pb);
  const pad = 40;
  g.textBaseline = "alphabetic";
  g.fillStyle = "#f4f0e6";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#1b1f26";
  g.fillRect(0, 0, W, 150);
  g.fillStyle = "#c4a574";
  g.fillRect(0, 150, W, 8);
  g.fillStyle = "#f4f0e6";
  fit(g, p.title, W - pad * 2, 54, "800", 28);
  g.fillText(p.title, pad, 82);
  g.fillStyle = "#c4a574";
  fit(g, p.sub, W - pad * 2, 26, "600", 14);
  g.fillText(clip(g, p.sub, W - pad * 2), pad, 124);
  // The number to call, in a band at the bottom; the rules fill the space above it.
  const extra = (p.after ? 1 : 0) + (p.portal ? 1 : 0);
  const bandH = 140 + extra * 36;
  const band = H - bandH;
  // Largest type that fits above the band: measure with a dry run (wrap draws, so draw off-canvas), then draw.
  const layout = (size: number, draw: boolean) => {
    let y = 222;
    for (const r of p.rows) {
      g.fillStyle = "#8a6f45";
      g.font = `800 ${Math.round(size * 0.8)}px ${SANS}`;
      if (draw) g.fillText(r.k.toUpperCase(), pad, y);
      y += Math.round(size * 1.35);
      g.fillStyle = "#1b1d22";
      g.font = `600 ${size}px ${SANS}`;
      y = (draw ? wrap(g, r.v.replace(/\.$/, ""), pad, y, W - pad * 2, Math.round(size * 1.22), 3) : wrap(g, r.v.replace(/\.$/, ""), -9999, y, W - pad * 2, Math.round(size * 1.22), 3)) + Math.round(size * 0.85);
    }
    return y;
  };
  let size = 34;
  while (size > 18 && layout(size, false) > band + 8) size -= 2;
  layout(size, true);
  g.fillStyle = "#b3261e";
  g.fillRect(0, band, W, bandH);
  g.fillStyle = "#ffffff";
  g.font = `800 24px ${SANS}`;
  g.fillText("NOT SURE? CALL", pad, band + 44);
  fit(g, p.call || "your helpdesk", W - pad * 2, 42, "800", 18);
  g.fillText(clip(g, p.call || "your helpdesk", W - pad * 2), pad, band + 96);
  let ly = band + 96;
  for (const t of [p.after, p.portal]) {
    if (!t) continue;
    ly += 36;
    fit(g, t, W - pad * 2, 24, "500", 14);
    g.fillText(clip(g, t, W - pad * 2), pad, ly);
  }
}
