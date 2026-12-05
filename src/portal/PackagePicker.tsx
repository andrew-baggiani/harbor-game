import { PACKAGES, PHISHING_LINE, type PackageId } from "@/content/week/packages";
import { Check, Shield } from "@/portal/ui";

/**
 * Pick a training package (src/content/week/packages.ts): Short Shift, Full Shift or Night Week. Shows the minutes
 * per person per year, what's included, and that phishing and email fraud are covered in every one. Used in setup,
 * the client's Training program tab and the MSP's Default program.
 */
export function PackagePicker({
  value,
  onChange,
  compact = false,
  minutes,
}: {
  value: PackageId;
  onChange: (p: PackageId) => void;
  /** Setup: one line of what's included instead of the list. */
  compact?: boolean;
  /** Minutes per person per year for each package, as configured (Night Week depends on the shifts chosen). */
  minutes?: Partial<Record<PackageId, number>>;
}) {
  return (
    <div role="radiogroup" aria-label="Training package" className="grid gap-3 md:grid-cols-3">
      {PACKAGES.map((p) => {
        const on = value === p.id;
        const mins = minutes?.[p.id] ?? p.minutes;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-package={p.id}
            onClick={() => onChange(p.id)}
            className={`flex flex-col rounded-xl border p-4 text-left transition ${on ? "border-site-violet bg-site-violet/10" : "border-white/10 hover:border-white/25"}`}
          >
            <span className="flex items-center justify-between gap-2 font-semibold">
              {p.name} {on ? <Check size={16} /> : null}
            </span>
            <span className="mt-1 text-2xl font-bold tabular-nums">
              ~{p.id === "week" ? `${Math.max(45, mins)}+` : mins}{" "}
              <span className="text-sm font-normal text-site-dim">min per person a year</span>
            </span>
            <span className="mt-1 text-sm text-site-dim">{p.audience}</span>
            {compact ? null : (
              <ul className="mt-3 space-y-1.5 border-t border-white/[0.07] pt-3 text-[13.5px] leading-snug text-site-mist">
                {p.includes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
            <span className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-site-mint/10 px-2.5 py-1 text-[12.5px] font-semibold text-site-mint ring-1 ring-site-mint/25">
              <Shield size={13} /> {PHISHING_LINE}
            </span>
          </button>
        );
      })}
    </div>
  );
}
