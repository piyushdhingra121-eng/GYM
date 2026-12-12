import type { ReactNode } from "react";
import { fmtCompactMoney, fmtMoney } from "@backend/money";
import { fmtMonth, fmtMonthLong } from "@backend/time";
import type { MonthRevenue } from "@backend/queries";

function niceCeil(n: number) {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  const r = n / p;
  const step = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((s) => r <= s) ?? 10;
  return step * p;
}

/** Monthly revenue as stacked bars (new joiners vs renewals). Pure CSS, no client JS. */
export function RevenueBars({ data, currency, height = 176 }: { data: MonthRevenue[]; currency: string; height?: number }) {
  const max = niceCeil(Math.max(0, ...data.map((d) => d.total)));
  const ticks = [max, max / 2, 0];
  return (
    <div>
      <div className="flex gap-2">
        <div className="tabular flex w-11 shrink-0 flex-col justify-between text-right text-[10px] text-muted" style={{ height }}>
          {ticks.map((t, i) => (
            <span key={i} className="leading-none">
              {t ? fmtCompactMoney(t, currency) : "0"}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height }} aria-hidden>
            {ticks.map((_, i) => (
              <div key={i} className="border-t border-dashed border-border" />
            ))}
          </div>
          <div className="relative flex items-end gap-1 sm:gap-2" style={{ height }}>
            {data.map((d) => (
              <div
                key={d.ym}
                className="flex h-full min-w-0 flex-1 flex-col justify-end"
                title={`${fmtMonthLong(d.ym)}: ${fmtMoney(d.total, currency)} (new ${fmtMoney(d.new, currency)}, renewals ${fmtMoney(d.renewal + d.other, currency)})`}
              >
                <div className="mx-auto flex w-full max-w-9 flex-col overflow-hidden rounded-t-md" style={{ height: `${(Math.max(d.total, 0) / max) * 100}%` }}>
                  <div className="bg-brand/40" style={{ flex: Math.max(d.new, 0) }} />
                  <div className="bg-brand" style={{ flex: Math.max(d.renewal + d.other, 0) }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-1 sm:gap-2">
            {data.map((d) => (
              <div key={d.ym} className="min-w-0 flex-1 text-center text-[10px] text-muted">
                {fmtMonth(d.ym)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-brand" /> Renewals
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-brand/40" /> New members
        </span>
      </div>
    </div>
  );
}

export function Donut({
  slices,
  size = 132,
  center,
}: {
  slices: { label: string; value: number; color: string }[];
  size?: number;
  center?: ReactNode;
}) {
  const total = slices.reduce((a, s) => a + s.value, 0) || 1;
  let acc = 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 36 36" className="size-full -rotate-90" role="img" aria-label="Members by status">
          <circle cx="18" cy="18" r="15.915" fill="none" stroke="var(--surface-2)" strokeWidth="4.5" />
          {slices
            .filter((s) => s.value > 0)
            .map((s) => {
              const pct = (s.value / total) * 100;
              const dash = Math.max(0, pct - 0.8);
              const el = (
                <circle
                  key={s.label}
                  cx="18"
                  cy="18"
                  r="15.915"
                  fill="none"
                  stroke={s.color}
                  strokeWidth="4.5"
                  strokeDasharray={`${dash} ${100 - dash}`}
                  strokeDashoffset={-acc}
                />
              );
              acc += pct;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{center}</div>
      </div>
      <ul className="min-w-[10rem] flex-1 space-y-2 text-sm">
        {slices.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="tabular font-semibold">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
