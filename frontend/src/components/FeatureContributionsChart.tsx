import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FeatureContribution } from '../types/api';

interface FeatureContributionsChartProps {
  contributions: FeatureContribution[];
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: FeatureContribution }>;
}

function fmtVal(val: number | null, unit: string): string {
  if (val === null || !Number.isFinite(val)) return 'Imputed (Median)';
  const num = Math.abs(val) >= 100 ? val.toFixed(1) : val.toFixed(3);
  return `${num} ${unit}`;
}

const ContributionTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || !payload[0]?.payload) return null;
  const item = payload[0].payload;
  const pctDelta = item.contribution * 100;
  return (
    <div className="rounded-lg border border-slate-700/80 bg-[#090f1d]/95 p-3 text-xs shadow-xl">
      <div className="font-semibold text-slate-100 mb-1">
        {item.label} <span className="text-slate-400">({item.feature})</span>
      </div>
      <div className="space-y-1 text-slate-300 tabular-nums">
        <div>
          Input Value:{' '}
          <span className="font-medium text-cyan-300">
            {fmtVal(item.value, item.unit)}
          </span>
        </div>
        <div>
          KOI Training Median:{' '}
          <span className="text-slate-200">
            {fmtVal(item.baseline_median, item.unit)}
          </span>
        </div>
        <div>
          Local Probability Shift:{' '}
          <span
            className={`font-semibold ${
              pctDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {pctDelta >= 0 ? '+' : ''}
            {pctDelta.toFixed(2)}%
          </span>
        </div>
        <div>
          Global Permutation Importance:{' '}
          <span className="text-slate-200">{(item.importance * 100).toFixed(1)}%</span>
        </div>
      </div>
    </div>
  );
};

export const FeatureContributionsChart: React.FC<FeatureContributionsChartProps> = ({
  contributions,
}) => {
  const chartData = contributions.map((item) => ({
    ...item,
    contributionPct: Number((item.contribution * 100).toFixed(2)),
  }));

  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Top Contributing Features (Local Δ Probability)
          </h4>
          <p className="text-[11px] text-slate-400">
            Emerald pushes toward CONFIRMED; rose pushes toward FALSE POSITIVE relative to KOI median
          </p>
        </div>
      </div>

      <div className="h-[270px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 4, right: 20, bottom: 4, left: 24 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
            <XAxis
              type="number"
              stroke="#64748b"
              tick={{ fill: '#94a3b8', fontSize: 11 }}
              tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}%`}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={110}
              stroke="#64748b"
              tick={{ fill: '#cbd5e1', fontSize: 11 }}
            />
            <ReferenceLine x={0} stroke="#475569" strokeWidth={1.5} />
            <Tooltip content={<ContributionTooltip />} cursor={{ fill: 'rgba(56,189,248,0.06)' }} />
            <Bar dataKey="contributionPct" radius={[3, 3, 3, 3]} isAnimationActive={false}>
              {chartData.map((entry) => (
                <Cell
                  key={entry.feature}
                  fill={
                    entry.contribution >= 0
                      ? '#10b981'
                      : '#f43f5e'
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
