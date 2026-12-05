import { useEffect, useMemo, useState } from "react";
import { minutesFor, shiftName } from "@/content/week/order";
import {
  ADDONS,
  addonsOn,
  CORE,
  PACES,
  cleanProgram,
  programDue,
  programFor,
  programMinutes,
  schedule,
  withAddons,
  type AddonId,
  type Pace,
  type Program,
} from "@/content/week/program";
import { Check, Lock, Panel, Pill, Switch, btn, field, shortDate } from "@/portal/ui";
import { EXTRAS, packageDef, type PackageId } from "@/content/week/packages";
import { PackagePicker } from "@/portal/PackagePicker";

const WINDOWS = [14, 21, 28, 42];
const toIso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");

/**
 * Choose what a client's training requires and how fast it comes. Used by a client's admin for their own program,
 * and by an MSP for the default every new client starts on (no fixed date there: it's relative to each person).
 */
export function ProgramEditor({
  value,
  onSave,
  saveLabel = "Save program",
  allowFixedDate = true,
  intro,
}: {
  value: Program;
  onSave: (p: Program) => Promise<void>;
  saveLabel?: string;
  allowFixedDate?: boolean;
  intro?: React.ReactNode;
}) {
  const [draft, setDraft] = useState<Program>(value);
  const [fixed, setFixed] = useState(!!value.dueAt);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setDraft(value);
    setFixed(!!value.dueAt);
  }, [value]);

  const on = addonsOn(draft);
  const toggle = (id: AddonId, v: boolean) => setDraft((d) => withAddons(d, v ? [...addonsOn(d), id] : addonsOn(d).filter((a) => a !== id)));
  const setPace = (pace: Pace) => setDraft((d) => cleanProgram({ ...d, pace, dueAt: pace === "sprint" ? d.dueAt : null }));
  const today = useMemo(() => {
    const t = new Date();
    t.setHours(9, 0, 0, 0);
    return t.getTime();
  }, []);
  const week = draft.package === "week";
  const setPackage = (pkg: PackageId) => setDraft((d) => cleanProgram({ ...d, package: pkg, shifts: pkg === "week" && d.package !== "week" ? undefined : d.shifts }));
  const setExtra = (id: "newHire" | "drills", v: boolean) => setDraft((d) => ({ ...d, extras: { ...d.extras, [id]: v } }));
  // The preview is someone invited today, so the new-hire shift shows when it's on.
  const preview = programFor({ ...draft, extras: { ...draft.extras, newHireSince: 0 } }, today);
  const slots = schedule(preview, today);
  const finish = programDue(preview, today);
  const pkgMinutes = {
    short: programMinutes(cleanProgram({ ...draft, package: "short" })),
    full: programMinutes(cleanProgram({ ...draft, package: "full" })),
    week: programMinutes(cleanProgram({ ...draft, package: "week", shifts: draft.package === "week" ? draft.shifts : undefined })),
  };
  const dirty = JSON.stringify(cleanProgram(draft)) !== JSON.stringify(cleanProgram(value));

  async function save() {
    setBusy(true);
    try {
      await onSave(cleanProgram({ ...draft, dueAt: draft.pace === "sprint" && fixed ? draft.dueAt : null }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {intro ? <p className="max-w-3xl text-site-mist">{intro}</p> : null}

      <Panel>
        <h3 className="text-lg font-bold">Package</h3>
        <p className="mt-1 text-sm text-site-dim">How much time a year each person gives the training. Same price per learner for Full Shift and Night Week.</p>
        <div className="mt-4">
          <PackagePicker value={draft.package} onChange={setPackage} minutes={pkgMinutes} />
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="space-y-5">
          {!week ? (
            <Panel>
              <h3 className="text-lg font-bold">{packageDef(draft.package).name}</h3>
              <ul className="mt-3 space-y-1.5 text-sm text-site-mist">
                {packageDef(draft.package).includes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <label className="mt-5 block text-sm font-semibold" htmlFor="window">
                {draft.package === "full" ? "Each shift is due" : "Each person finishes within"}
              </label>
              <select
                id="window"
                value={draft.windowDays}
                onChange={(e) => setDraft((d) => cleanProgram({ ...d, windowDays: Number(e.target.value) }))}
                className={`${field} mt-2 max-w-xs [color-scheme:dark]`}
              >
                {WINDOWS.map((w) => (
                  <option key={w} value={w}>
                    {draft.package === "full" ? `within ${w / 7} weeks of it opening` : `${w / 7} weeks of being invited`}
                  </option>
                ))}
              </select>
              {draft.package === "full" ? (
                <p className="mt-3 text-sm text-site-dim">Monday opens the day someone's invited. The follow-up shift opens about six months later.</p>
              ) : null}
            </Panel>
          ) : null}
          <Panel>
            <h3 className="text-lg font-bold">Add-ons</h3>
            <div className="mt-4 space-y-4">
              {EXTRAS.map((x) => (
                <div key={x.id} className="rounded-xl border border-white/10 p-4" data-extra={x.id}>
                  <Switch checked={!!draft.extras[x.id]} onChange={(v) => setExtra(x.id, v)} label={`${x.label} · about ${x.minutes} min`} hint={x.note} />
                </div>
              ))}
            </div>
          </Panel>
          {week ? (
          <Panel>
            <h3 className="text-lg font-bold">What's required</h3>
            <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold">The work week</p>
                <Pill tone="dim">
                  <Lock size={13} /> Always included
                </Pill>
              </div>
              <p className="mt-1 text-sm text-site-dim">
                {CORE.map(shiftName).join(", ")}: phishing, calls, wire fraud, vendors, data, travel, incidents. About{" "}
                {CORE.reduce((s, id) => s + minutesFor(id), 0)} minutes.
              </p>
            </div>
            <div className="mt-4 space-y-4">
              {ADDONS.map((a) => (
                <div key={a.id} className="rounded-xl border border-white/10 p-4">
                  <Switch
                    checked={on.includes(a.id)}
                    onChange={(v) => toggle(a.id, v)}
                    label={`${a.label} · about ${a.shifts.reduce((s, id) => s + minutesFor(id), 0)} min`}
                    hint={`${a.note}${on.includes(a.id) ? "" : " Off: still there as an optional extra."}`}
                  />
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-site-dim">Role tracks for admins, finance and the help desk are assigned per person, on the People tab.</p>
          </Panel>
          ) : null}

          {week ? (
          <Panel>
            <h3 className="text-lg font-bold">Pace</h3>
            <div role="radiogroup" aria-label="Pace" className="mt-4 grid gap-3 sm:grid-cols-3">
              {PACES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={draft.pace === p.id}
                  onClick={() => setPace(p.id)}
                  className={`rounded-xl border p-4 text-left transition ${draft.pace === p.id ? "border-site-violet bg-site-violet/10" : "border-white/10 hover:border-white/25"}`}
                >
                  <span className="flex items-center justify-between font-semibold">
                    {p.label} {draft.pace === p.id ? <Check size={16} /> : null}
                  </span>
                  <span className="mt-1 block text-sm text-site-dim">{p.note}</span>
                </button>
              ))}
            </div>
            {draft.pace === "sprint" ? (
              <div className="mt-5 space-y-3">
                <label className="block text-sm font-semibold" htmlFor="window">
                  Each person finishes within
                </label>
                <select
                  id="window"
                  disabled={fixed}
                  value={draft.windowDays}
                  onChange={(e) => setDraft((d) => cleanProgram({ ...d, windowDays: Number(e.target.value) }))}
                  className={`${field} max-w-xs [color-scheme:dark] disabled:opacity-50`}
                >
                  {WINDOWS.map((w) => (
                    <option key={w} value={w}>
                      {w / 7} weeks of being invited
                    </option>
                  ))}
                </select>
                {allowFixedDate ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} className="accent-[#8b2cf5]" />
                      Or everyone by a fixed date (an audit, say)
                    </label>
                    {fixed ? (
                      <input
                        type="date"
                        aria-label="Finish by"
                        value={toIso(draft.dueAt)}
                        onChange={(e) => setDraft((d) => ({ ...d, dueAt: e.target.value ? Date.parse(`${e.target.value}T23:59:00`) : null }))}
                        className={`${field} w-auto [color-scheme:dark]`}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 text-sm text-site-dim">
                Each person's schedule starts the day they're invited, so new hires get the same runway. Finishing early doesn't skip ahead: the next
                shift opens on its date.
              </p>
            )}
          </Panel>
          ) : null}
        </div>

        <Panel className="h-fit lg:!sticky lg:top-6">
          <h3 className="text-lg font-bold">Someone invited today</h3>
          <dl className="mt-4 grid grid-cols-3 gap-3">
            <div>
              <dt className="text-[13px] text-site-dim">Shifts</dt>
              <dd className="num text-2xl font-bold">{preview.shifts.length}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-site-dim">In the game</dt>
              <dd className="num text-2xl font-bold">{programMinutes(preview)} min</dd>
            </div>
            <div>
              <dt className="text-[13px] text-site-dim">Click-through</dt>
              <dd className="num text-2xl font-bold">{programMinutes(preview, "course")} min</dd>
            </div>
          </dl>
          <ol className="mt-5 space-y-1.5 text-sm">
            {slots.map((s, i) => (
              <li key={s.id} className="flex items-baseline justify-between gap-3 border-t border-white/[0.06] pt-1.5">
                <span>
                  <span className="text-site-dim">{i + 1}.</span> {shiftName(s.id)} <span className="text-site-dim">· {minutesFor(s.id)} min</span>
                </span>
                <span className="text-site-mist">
                  {s.opensAt <= today ? `due ${shortDate(s.dueAt)}` : `${shortDate(s.opensAt)} → ${shortDate(s.dueAt)}`}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-site-mist">
            All done by <strong className="text-site-paper">{shortDate(finish)}</strong>. Shifts go in order; anything not required stays open as an optional
            extra once Monday's done.
          </p>
          <p className="mt-3 rounded-lg bg-site-mint/10 px-3 py-2 text-sm font-semibold text-site-mint ring-1 ring-site-mint/25" data-phishing="covered">
            Phishing and email fraud: covered
            <span className="mt-0.5 block font-normal text-site-mist">
              {packageDef(draft.package)
                .phishing.map((p) => p.label)
                .join("; ")}
              .
            </span>
          </p>
          {draft.extras.drills ? <p className="mt-3 text-sm text-site-dim">Plus a two-minute drill each month: one decision, recorded, not required.</p> : null}
          <button type="button" disabled={busy || !dirty} onClick={() => void save()} className={`${btn.primary} mt-5 w-full`}>
            {busy ? "Saving…" : dirty ? saveLabel : "Saved"}
          </button>
        </Panel>
      </div>
    </div>
  );
}
