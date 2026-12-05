import { scenarioLine, summaryRows } from "@/content/playbook";
import { playbook } from "@/game/playbook";

// The company's own procedure under a decision's feedback, in the game's colours (courses, week shifts, Monday's
// report). Renders nothing when the playbook doesn't cover the decision, so the generic debrief stands alone.

export function PlaybookNote({ scenarioId, className = "" }: { scenarioId: string; className?: string }) {
  const pb = playbook();
  const line = scenarioLine(pb, scenarioId);
  if (!line) return null;
  return (
    <div data-playbook-note className={`rounded-xl border border-[#c4a574]/35 bg-[#c4a574]/[0.08] px-4 py-3 ${className}`}>
      <p className="font-game text-[11px] tracking-[0.18em] text-[#c4a574] uppercase">{pb.companyName ? `At ${pb.companyName}` : "At your company"}</p>
      <p className="mt-1 text-[15px] leading-snug text-[#f0e6d0]">{line}</p>
    </div>
  );
}

/** The end-of-shift recap: the company's rules, once, under the night's results. */
export function PlaybookRecap({ className = "" }: { className?: string }) {
  const pb = playbook();
  const rows = summaryRows(pb);
  if (!rows.length) return null;
  return (
    <div data-playbook-recap className={`border-t border-white/10 pt-5 ${className}`}>
      <p className="font-game text-[11px] tracking-[0.26em] text-[#c4a574] uppercase">{pb.companyName ? `How ${pb.companyName} does it` : "How your company does it"}</p>
      <dl className="mt-3 space-y-2 text-sm leading-snug">
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="font-game text-[11px] tracking-[0.14em] text-[#a8a59c] uppercase">{r.label}</dt>
            <dd className="text-[#f4f0e6] break-words">{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
