// What an MSP keeps: clients × learners × the price they set, minus $1.25 per active learner. Every number moves as
// the sliders do, so a partner can see their own book in it before they apply.
import { useId, useMemo, useState } from "react";
import { useTween, usd } from "@/site/motion";

const COST = 1.25;

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
}) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[15px] text-site-mist">
          {label}
        </label>
        <output
          htmlFor={id}
          className="text-xl font-bold tabular-nums"
          style={{ fontStretch: "112%" }}
        >
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="range mt-3 w-full"
        style={{ "--fill": `${pct}%` } as React.CSSProperties}
      />
    </div>
  );
}

export function MarginCalc() {
  const [clients, setClients] = useState(12);
  const [learners, setLearners] = useState(25);
  const [price, setPrice] = useState(3.5);

  const m = useMemo(() => {
    const seats = clients * learners;
    const revenue = seats * price;
    const cost = seats * COST;
    const margin = revenue - cost;
    return {
      seats,
      revenue,
      cost,
      margin,
      year: margin * 12,
      pct: revenue > 0 ? (margin / revenue) * 100 : 0,
    };
  }, [clients, learners, price]);

  const monthly = useTween(m.margin, 450);
  const yearly = useTween(m.year, 450);
  const share = Math.max(0, Math.min(100, m.pct));

  return (
    <div className="calc grid gap-5 rounded-[22px] border border-white/[0.08] bg-[#121620] p-5 sm:gap-8 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:gap-12 lg:p-10">
      <div className="flex flex-col gap-5 sm:gap-7">
        <Slider
          label="Clients on the program"
          value={clients}
          min={1}
          max={80}
          step={1}
          onChange={setClients}
          format={(v) => String(v)}
        />
        <Slider
          label="Learners per client, on average"
          value={learners}
          min={5}
          max={250}
          step={5}
          onChange={setLearners}
          format={(v) => String(v)}
        />
        <Slider
          label="Your price per learner, per month"
          value={price}
          min={1.5}
          max={8}
          step={0.25}
          onChange={setPrice}
          format={(v) => usd(v, true)}
        />
        <p className="text-[13px] leading-relaxed text-site-dim sm:text-[13.5px]">
          You pay {usd(COST, true)} per active learner, billed monthly. Ex-employees and unused
          seats aren't billed. You set and bill your clients' price.
        </p>
      </div>

      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-white/[0.02] p-4 ring-1 ring-white/[0.06] sm:gap-6 sm:p-6">
        <div>
          <p className="text-[14px] text-site-dim">You keep each month</p>
          <p className="display mt-1 text-[40px] !leading-none tabular-nums text-site-mint sm:text-[56px]">
            {usd(Math.round(monthly))}
          </p>
          <p className="mt-2 text-site-mist">
            <span className="tabular-nums">{usd(Math.round(yearly))}</span> a year
          </p>
        </div>
        <div>
          <div className="flex h-3 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
            <span
              className="h-full bg-site-mint transition-[width] duration-500"
              style={{ width: `${share}%` }}
            />
            <span className="h-full flex-1 bg-site-violet/60" />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-3 text-[14px]">
            <div>
              <dt className="text-site-dim">Learners</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{m.seats.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-site-dim">You bill</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{usd(Math.round(m.revenue))}</dd>
            </div>
            <div>
              <dt className="text-site-dim">Margin</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-site-mint">
                {Math.round(m.pct)}%
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
