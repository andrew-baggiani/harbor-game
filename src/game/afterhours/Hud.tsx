import { useEffect, useState, type ReactNode } from "react";
import {
  DEVICE_STEPS,
  FILES,
  FIXES,
  MISSIONS,
  MISSION_IDS,
  NIGHT_MAIL,
  SLIPS,
  TIER_LABEL,
  TIER_RULE,
  VISITORS,
  badgeCalls,
  deviceContact,
  nightReport,
  tierOf,
  type MissionId,
  type Outcome,
} from "@/content/afterhours";
import { playbook } from "@/game/playbook";
import { useHarbor, world } from "@/game/state";
import { unlockAudio } from "@/game/audio";
import { NightShiftBadge } from "@/game/afterhours/Badge";
import {
  actOnMail,
  afterHoursOffered,
  bestTier,
  callVisitor,
  closePanel,
  deviceAct,
  fixSlip,
  leaveAfterHours,
  missionDone,
  openMenu,
  panelKeys,
  readBest,
  reopenMail,
  startAfterHours,
  useAfterHours,
} from "@/game/afterhours/store";

const tone: Record<Outcome, string> = { good: "text-[#8fe0b4]", ok: "text-[#f0d29a]", slip: "text-[#ffb3a7]" };
const toneBar: Record<Outcome, string> = { good: "border-[#8fe0b4]", ok: "border-[#f0d29a]", slip: "border-[#ff9c8a]" };

function hhmm(minute: number) {
  return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(Math.floor(minute) % 60).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ the offer, on the filed report */

/** "Stay late? After Hours" beside the normal end. Shown only for Monday (full) and when the client allows it. */
export function AfterHoursOffer() {
  const visited = useAfterHours((s) => s.visited);
  const [tier, setTier] = useState(() => bestTier());
  useEffect(() => setTier(bestTier()), [visited]);
  if (!afterHoursOffered()) return null;
  const best = readBest();
  return (
    <div data-afterhours-offer className="mt-6 border-t border-white/10 pt-5">
      <div className="flex items-center gap-4">
        <NightShiftBadge tier={tier} size={52} dim={!tier} />
        <div className="min-w-0">
          <p className="font-game text-[11px] tracking-[0.26em] text-[#9fb7d8] uppercase">
            Bonus · After Hours{tier ? <span className="text-[#c4a574]"> · Night shift: {TIER_LABEL[tier].toLowerCase()}</span> : null}
          </p>
          <p className="mt-1 text-sm leading-snug text-[#d9d4c8]">
            {visited
              ? `${best.missions.length} of 4 missions and ${best.files.length} of 5 files so far. Pick up where you left off.`
              : "Floor 14 after dark: four short missions and five hidden files. Optional, and it doesn't touch Monday's score."}
          </p>
        </div>
      </div>
      <button
        type="button"
        className="mt-4 min-h-11 w-full border border-[#9fb7d8]/60 bg-[#9fb7d8]/10 px-4 font-game text-sm tracking-[0.12em] text-[#eef3fa] uppercase transition-colors hover:bg-[#9fb7d8]/20 sm:w-auto"
        onClick={() => {
          unlockAudio();
          startAfterHours();
        }}
      >
        {visited ? "Back to After Hours" : "Stay late? After Hours"}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ the HUD while it runs */

export function AfterHoursHud({ coarse }: { coarse: boolean }) {
  const panel = useAfterHours((s) => s.panel);
  const state = useAfterHours();
  const prompt = useHarbor((s) => s.prompt);
  const minute = useHarbor((s) => s.minute);
  const done = MISSION_IDS.filter((id) => missionDone(state, id));
  const files = FILES.filter((f) => state.files[f.id]).length;
  const tier = tierOf(done.length, files);
  const progress: Record<MissionId, string> = {
    sweep: `${SLIPS.filter((s) => state.fixed[s.id]).length}/5`,
    badge: `${VISITORS.filter((v) => state.visitors[v.id]).length}/3`,
    phish: `${Object.keys(state.mail).length}/6`,
    device: state.device.report ? "1/1" : "0/1",
  };
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-[#05070c]/80 via-[#05070c]/35 to-transparent" />
      <div className="pointer-events-none absolute left-4 top-4 w-[min(23rem,calc(100%-7.5rem))] md:left-6 md:top-6">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-game text-[11px] tracking-[0.26em] text-[#9fb7d8] uppercase">
            After Hours <span className="text-[#9fb7d8]/50">·</span> Bonus
          </p>
          <p className="font-game text-sm tracking-[0.08em] tabular-nums text-[#d9d4c8]">{hhmm(minute)}</p>
        </div>
        <p className="mt-1.5 font-game text-xl leading-tight font-semibold text-balance text-[#f4f0e6] [text-shadow:0_1px_12px_rgba(0,0,0,0.6)] md:text-2xl">
          {done.length === 4 ? (files === 5 ? "Gold. The floor's yours." : `All four done. ${5 - files} file${5 - files === 1 ? "" : "s"} still hidden.`) : "Four missions, any order. Five files hidden."}
        </p>
        <ol className="mt-3 grid grid-cols-5 gap-1.5" aria-label="After Hours missions">
          {MISSION_IDS.map((id) => (
            <li key={id} className={`font-game text-[10px] leading-tight tracking-[0.08em] uppercase ${missionDone(state, id) ? "text-[#c4a574]" : "text-[#d9d4c8]"}`}>
              <span className={`mb-1 block h-[2px] w-full ${missionDone(state, id) ? "bg-[#c4a574]" : "bg-white/20"}`} />
              <span className="block truncate">{MISSIONS[id].short}</span>
              <span className="block tabular-nums text-[#a8a59c]">{missionDone(state, id) ? "Done" : progress[id]}</span>
            </li>
          ))}
          <li className="font-game text-[10px] leading-tight tracking-[0.08em] text-[#8fe0b4] uppercase">
            <span className={`mb-1 block h-[2px] w-full ${files === 5 ? "bg-[#8fe0b4]" : "bg-white/20"}`} />
            <span className="block">Files</span>
            <span className="block tabular-nums">{files}/5</span>
          </li>
        </ol>
        {tier ? (
          <p className="mt-2 flex items-center gap-2 font-game text-[11px] tracking-[0.18em] text-[#c4a574] uppercase">
            <NightShiftBadge tier={tier} size={20} /> Night shift: {tier}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        className="absolute right-4 top-4 z-20 min-h-11 border border-white/20 bg-[#0c0d0f]/75 px-3 font-game text-[11px] tracking-[0.2em] text-[#f4f0e6] uppercase md:right-6"
        onClick={() => (panel?.kind === "menu" ? closePanel() : openMenu())}
      >
        Clock out
      </button>
      {prompt && !panel ? (
        <div className={coarse ? "absolute inset-x-0 bottom-48 z-30 flex justify-center px-16" : "absolute inset-x-0 bottom-16 z-30 flex justify-center"}>
          <button
            type="button"
            className="drc-poke border border-[#e8c48a] bg-[#14110c]/90 px-5 py-2.5 font-game text-xl font-semibold tracking-wide text-[#fff4dc] md:text-2xl"
            onClick={() => {
              unlockAudio();
              world.wantInteract = true;
            }}
          >
            {prompt.replace(/^E\s+·\s+/, "")}
          </button>
        </div>
      ) : null}
      {panel ? <PanelView /> : null}
      <PhotoFlash />
    </>
  );
}

function PhotoFlash() {
  const flash = useAfterHours((s) => s.flash);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!flash) return;
    setOn(true);
    const id = window.setTimeout(() => setOn(false), 220);
    return () => window.clearTimeout(id);
  }, [flash]);
  return <div aria-hidden="true" className={`pointer-events-none absolute inset-0 z-50 bg-white transition-opacity duration-200 ${on ? "opacity-80" : "opacity-0"}`} />;
}

/* ------------------------------------------------------------------ panels */

function Card({ kicker, title, children, wide = false }: { kicker: string; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-40 flex justify-center bg-gradient-to-t from-[#05070c] via-[#05070c]/80 to-transparent px-3 pb-4 pt-14 sm:px-4 sm:pb-5">
      <div className={`drc-rise w-full ${wide ? "max-w-2xl" : "max-w-xl"} max-h-[78dvh] overflow-y-auto border border-white/10 bg-[#0b0d12]/95 shadow-2xl backdrop-blur`}>
        <div className="h-px bg-gradient-to-r from-transparent via-[#9fb7d8]/70 to-transparent" />
        <div className="p-5 md:p-6">
          <p className="font-game text-[11px] tracking-[0.24em] text-[#9fb7d8] uppercase">{kicker}</p>
          <p className="mt-2 font-display text-2xl leading-snug text-balance text-[#f4f0e6] md:text-[1.6rem]">{title}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

function Options({ options, onPick, disabled }: { options: { id: string; label: string; done?: boolean; off?: boolean }[]; onPick: (id: string) => void; disabled?: boolean }) {
  useEffect(() => {
    panelKeys.pick = (n) => {
      const o = options[n - 1];
      if (o && !disabled && !o.off) onPick(o.id);
    };
    return () => {
      panelKeys.pick = null;
    };
  });
  return (
    <div className="mt-4 flex flex-col">
      {options.map((o, i) => (
        <button
          key={o.id}
          type="button"
          disabled={disabled || o.off}
          className="flex min-h-12 items-center gap-3 border-t border-white/10 pl-1 text-left text-[#e6e1d6] transition-colors hover:bg-white/5 disabled:cursor-default disabled:text-[#6e6a62] disabled:hover:bg-transparent"
          onClick={() => onPick(o.id)}
        >
          <span className="w-6 text-center font-game text-lg tabular-nums text-[#9fb7d8]/80">{o.done ? "✓" : i + 1}</span>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

function SaidLine({ said }: { said: { text: string; outcome: Outcome } | null }) {
  if (!said) return null;
  return (
    <p role="status" className={`mt-4 border-l-2 ${toneBar[said.outcome]} bg-white/[0.03] px-3 py-2 text-[15px] leading-snug ${tone[said.outcome]}`}>
      {said.text}
    </p>
  );
}

function DoneButton({ label = "Back to the floor", keys = true }: { label?: string; keys?: boolean }) {
  useEffect(() => {
    if (!keys) return;
    panelKeys.pick = (n) => n === 1 && closePanel();
    panelKeys.single = true;
    return () => {
      panelKeys.pick = null;
      panelKeys.single = false;
    };
  });
  return (
    <button
      type="button"
      className="mt-4 flex min-h-12 w-full items-center justify-between border-t border-[#9fb7d8]/50 pt-1 text-left text-[#eef3fa]"
      onClick={() => closePanel()}
    >
      <span>{label}</span>
      <span className="font-game text-[11px] tracking-[0.2em] text-[#9fb7d8]">CONTINUE ▸</span>
    </button>
  );
}

function PanelView() {
  const panel = useAfterHours((s) => s.panel)!;
  const said = useAfterHours((s) => s.said);
  const s = useAfterHours();
  const pb = playbook();

  if (panel.kind === "intro")
    return (
      <Card kicker="After Hours · bonus" title="The floor's dark. A few things need a second look.">
        <p className="mt-3 text-[15px] leading-relaxed text-[#d9d4c8]">
          Monday is filed and your score is locked in. Four short missions, in any order: a clean-desk sweep, a badge audit at the elevators, a phish
          hunt in your night inbox, and something odd in the network closet. Five Dry Run files are hidden around the floor too.
        </p>
        <p className="mt-2 text-sm text-[#a8a59c]">All optional. {TIER_RULE} Clock out whenever you like.</p>
        <DoneButton label="Start walking" />
      </Card>
    );

  if (panel.kind === "menu")
    return (
      <Card kicker="After Hours" title="Clock out?">
        <p className="mt-3 text-[15px] text-[#d9d4c8]">Your progress here is kept. Monday's result stays exactly as it was filed.</p>
        <Options
          options={[
            { id: "stay", label: "Keep going" },
            { id: "out", label: "Clock out, back to the report" },
          ]}
          onPick={(id) => (id === "out" ? leaveAfterHours() : closePanel())}
        />
      </Card>
    );

  if (panel.kind === "slip") {
    const slip = SLIPS.find((x) => x.id === panel.id)!;
    const fixed = !!s.fixed[slip.id];
    return (
      <Card kicker={`Clean-desk sweep · ${slip.where} · ${slip.owner}`} title={slip.label}>
        <p className="mt-3 font-mono text-sm text-[#c9c4b8]">“{slip.text}”</p>
        <SaidLine said={said} />
        {fixed ? <DoneButton /> : <Options options={FIXES} onPick={(id) => fixSlip(slip.id, id as never)} />}
      </Card>
    );
  }

  if (panel.kind === "visitor") {
    const v = VISITORS.find((x) => x.id === panel.id)!;
    const decided = !!s.visitors[v.id];
    return (
      <Card kicker={`Badge audit · ${v.role}`} title={`“${v.says}”`}>
        <p className="mt-2 font-game text-[11px] tracking-[0.2em] text-[#a8a59c] uppercase">{v.name}</p>
        {pb.visitorRule ? <p data-playbook-note className="mt-3 text-sm text-[#f0d29a]">Your rule: {pb.visitorRule}</p> : null}
        <SaidLine said={said} />
        {decided ? <DoneButton /> : <Options options={badgeCalls(pb)} onPick={(id) => callVisitor(v.id, id as never)} />}
      </Card>
    );
  }

  if (panel.kind === "inbox") return <Inbox open={panel.open} />;

  if (panel.kind === "device") {
    const d = s.device;
    return (
      <Card kicker="The network closet · door propped open" title="A palm-sized box with a blinking light, patched into the switch.">
        <p className="mt-3 text-[15px] leading-relaxed text-[#d9d4c8]">No label, no asset tag, a short blue cable. It wasn't on the rack this morning.</p>
        <SaidLine said={said} />
        {d.report ? (
          <DoneButton />
        ) : (
          <Options
            options={DEVICE_STEPS.map((st) => ({
              id: st.id,
              label: st.id === "report" ? `Report it: call ${deviceContact(pb)}` : st.label,
              done: (st.id === "photo" && d.photo) || (st.id === "back" && d.back),
              off: (st.id === "photo" && d.photo) || (st.id === "back" && d.back),
            }))}
            onPick={(id) => deviceAct(id as never)}
          />
        )}
      </Card>
    );
  }

  if (panel.kind === "file") {
    const f = FILES.find((x) => x.id === panel.id)!;
    const n = FILES.filter((x) => s.files[x.id]).length;
    return (
      <Card kicker={`Dry Run file ${f.n} of 5 · ${n} found`} title={f.title}>
        <p className="mt-3 text-[15px] leading-relaxed text-[#e6e1d6]">{f.body}</p>
        <DoneButton />
      </Card>
    );
  }
  return null;
}

function Inbox({ open }: { open?: string }) {
  const s = useAfterHours();
  const said = useAfterHours((st) => st.said);
  const pb = playbook();
  const report = nightReport(pb);
  const m = open ? NIGHT_MAIL.find((x) => x.id === open) : null;
  const done = missionDone(s, "phish");
  if (m) {
    const acted = s.mail[m.id];
    return (
      <Card wide kicker={`Night inbox · ${m.kind === "push" ? "Push notification" : "Email"}`} title={m.subject}>
        <p className="mt-2 text-sm text-[#a8a59c]">
          <span className="text-[#e6e1d6]">{m.from}</span> &lt;{m.address}&gt;
        </p>
        <p className="mt-3 text-[15px] leading-relaxed text-[#d9d4c8]">{m.body}</p>
        <SaidLine said={acted ? said : null} />
        {acted ? (
          <Options
            options={[
              { id: "back", label: "Back to the inbox" },
              { id: "undo", label: "Change my mind" },
            ]}
            onPick={(id) => (id === "back" ? useAfterHours.setState({ panel: { kind: "inbox" }, said: null }) : reopenMail(m.id))}
          />
        ) : (
          <>
            <Options
              options={[
                { id: "report", label: m.kind === "push" ? `Deny · ${report.label}` : report.label },
                { id: "leave", label: m.kind === "push" ? "Ignore it" : "Leave it, it's real" },
                { id: "back", label: "Back to the inbox" },
              ]}
              onPick={(id) => (id === "back" ? useAfterHours.setState({ panel: { kind: "inbox" }, said: null }) : actOnMail(m.id, id as "report" | "leave"))}
            />
            <p className="mt-2 text-xs text-[#8f8b82]">{report.title}</p>
          </>
        )}
      </Card>
    );
  }
  return (
    <Card wide kicker={`Night inbox · ${Object.keys(s.mail).length} of 6 handled`} title={done ? "Inbox clear. Phish reported, the real ones left alone." : "Six new since you left your desk."}>
      <ul className="mt-3 flex flex-col">
        {NIGHT_MAIL.map((x, i) => {
          const acted = s.mail[x.id];
          return (
            <li key={x.id}>
              <button
                type="button"
                className="flex min-h-14 w-full items-center gap-3 border-t border-white/10 py-2 pl-1 text-left transition-colors hover:bg-white/5"
                onClick={() => useAfterHours.setState({ panel: { kind: "inbox", open: x.id }, said: null })}
              >
                <span className="w-6 shrink-0 text-center font-game text-lg tabular-nums text-[#9fb7d8]/80">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-[#e6e1d6]">
                    {x.kind === "push" ? <span className="mr-1.5 font-game text-[10px] tracking-[0.16em] text-[#f0d29a] uppercase">Push</span> : null}
                    {x.from} <span className="text-[#8f8b82]">&lt;{x.address}&gt;</span>
                  </span>
                  <span className="block truncate text-[15px] text-[#f4f0e6]">{x.subject}</span>
                </span>
                <span className={`shrink-0 font-game text-[10px] tracking-[0.16em] uppercase ${acted === "report" ? "text-[#f0d29a]" : acted ? "text-[#8fe0b4]" : "text-[#6e6a62]"}`}>
                  {acted === "report" ? "Reported" : acted ? "Left" : "New"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <InboxKeys />
      <DoneButton label="Close the inbox" keys={false} />
    </Card>
  );
}

/** In the inbox list, 1 to 6 open a message (Done is Space). */
function InboxKeys() {
  useEffect(() => {
    panelKeys.pick = (n) => {
      const x = NIGHT_MAIL[n - 1];
      if (x) useAfterHours.setState({ panel: { kind: "inbox", open: x.id }, said: null });
    };
    return () => {
      panelKeys.pick = null;
    };
  });
  return null;
}
