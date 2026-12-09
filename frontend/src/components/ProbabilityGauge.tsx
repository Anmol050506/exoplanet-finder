import React from 'react';

interface ProbabilityGaugeProps {
  probability: number;
  prediction: string;
  confidenceBand: string;
}

export const ProbabilityGauge: React.FC<ProbabilityGaugeProps> = ({
  probability,
  prediction,
  confidenceBand,
}) => {
  const clamped = Math.max(0, Math.min(1, probability));
  const pct = clamped * 100;

  const radius = 84;
  const cx = 120;
  const cy = 112;
  const circumference = Math.PI * radius;
  const strokeDashoffset = circumference * (1 - clamped);

  let accentStroke = '#f43f5e';
  let badgeClass = 'border-rose-500/40 bg-rose-500/15 text-rose-300';
  if (clamped >= 0.55) {
    accentStroke = '#10b981';
    badgeClass = 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
  } else if (clamped >= 0.45) {
    accentStroke = '#f59e0b';
    badgeClass = 'border-amber-500/40 bg-amber-500/15 text-amber-300';
  }

  return (
    <div className="flex flex-col items-center rounded-xl border border-slate-800/90 bg-slate-900/50 p-5">
      <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
        Exoplanet Confirmation Probability
      </div>

      <svg viewBox="0 0 240 132" className="mt-2 h-36 w-60 overflow-visible">
        <path
          d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
          fill="none"
          stroke="#1e293b"
          strokeWidth={14}
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
          fill="none"
          stroke={accentStroke}
          strokeWidth={14}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 320ms ease, stroke 240ms ease' }}
        />
        <text
          x={cx}
          y={cy - 18}
          textAnchor="middle"
          className="fill-slate-100 text-3xl font-bold tabular-nums"
        >
          {pct.toFixed(1)}%
        </text>
        <text
          x={cx}
          y={cy + 6}
          textAnchor="middle"
          className="fill-slate-400 text-[11px] uppercase tracking-wider"
        >
          P(CONFIRMED)
        </text>
      </svg>

      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${badgeClass}`}>
          {prediction}
        </span>
        <span className="rounded-full border border-slate-700 bg-slate-800/70 px-3 py-1 text-xs text-slate-300">
          {confidenceBand}
        </span>
      </div>
    </div>
  );
};
