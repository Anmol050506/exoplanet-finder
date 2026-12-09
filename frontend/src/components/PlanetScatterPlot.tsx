import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Label,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type { PlanetPlotPoint } from '../types/api';

type OrbitRangeMode = 'core' | 'full';

interface PlanetScatterPlotProps {
  points: PlanetPlotPoint[];
  selectedPlanetName: string | null;
  onSelectPlanet: (plName: string) => void;
  loading?: boolean;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: PlanetPlotPoint }>;
}

const CORE_MIN_PERIOD = 0.1;
const CORE_MAX_PERIOD = 10000;

function formatNum(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value >= 1000
    ? value.toLocaleString(undefined, { maximumFractionDigits: 1 })
    : value.toFixed(digits);
}

function formatPeriodTick(val: number): string {
  if (val >= 1_000_000) return `${Number((val / 1_000_000).toFixed(1))}M`;
  if (val >= 1_000) return `${Number((val / 1_000).toFixed(1))}k`;
  return String(val);
}

const CustomTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-slate-700/80 bg-[#090f1d]/95 p-3 shadow-xl backdrop-blur-md text-xs">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="font-semibold text-slate-100">{p.pl_name}</span>
        {p.in_habitable_zone && (
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
              p.is_earth_sized
                ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
            }`}
          >
            {p.is_earth_sized ? 'Earth-Sized HZ' : 'Habitable Zone'}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-slate-300 tabular-nums">
        <span className="text-slate-400">Host Star:</span>
        <span>{p.hostname ?? '—'}</span>
        <span className="text-slate-400">Orbital Period:</span>
        <span>{formatNum(p.pl_orbper)} d</span>
        <span className="text-slate-400">Planet Radius:</span>
        <span>{formatNum(p.pl_rade)} R⊕</span>
        <span className="text-slate-400">Eq. Temp:</span>
        <span>{p.pl_eqt !== null ? `${Math.round(p.pl_eqt)} K` : '—'}</span>
        <span className="text-slate-400">Method:</span>
        <span>{p.discoverymethod ?? '—'}</span>
      </div>
      <div className="mt-2 pt-1.5 border-t border-slate-800 text-[10px] text-cyan-400">
        Click dot to inspect telemetry drawer
      </div>
    </div>
  );
};

function computeLogTicks(minVal: number, maxVal: number, baseTicks: number[]): number[] {
  return baseTicks.filter((t) => t >= minVal && t <= maxVal);
}

export const PlanetScatterPlot: React.FC<PlanetScatterPlotProps> = ({
  points,
  selectedPlanetName,
  onSelectPlanet,
  loading = false,
}) => {
  const [rangeMode, setRangeMode] = useState<OrbitRangeMode>('core');

  const {
    generalPoints,
    hzPoints,
    earthHzPoints,
    visibleCount,
    outlierCount,
    xDomain,
    yDomain,
    xTicks,
    yTicks,
  } = useMemo(() => {
    const general: PlanetPlotPoint[] = [];
    const hz: PlanetPlotPoint[] = [];
    const earthHz: PlanetPlotPoint[] = [];

    let minP = Infinity;
    let maxP = 0;
    let minR = Infinity;
    let maxR = 0;
    let outliers = 0;
    let shown = 0;

    for (const pt of points) {
      const inCore = pt.pl_orbper >= CORE_MIN_PERIOD && pt.pl_orbper <= CORE_MAX_PERIOD;
      if (rangeMode === 'core' && !inCore) {
        outliers += 1;
        continue;
      }

      shown += 1;
      if (pt.pl_orbper < minP) minP = pt.pl_orbper;
      if (pt.pl_orbper > maxP) maxP = pt.pl_orbper;
      if (pt.pl_rade < minR) minR = pt.pl_rade;
      if (pt.pl_rade > maxR) maxR = pt.pl_rade;

      if (pt.in_habitable_zone && pt.is_earth_sized) {
        earthHz.push(pt);
      } else if (pt.in_habitable_zone) {
        hz.push(pt);
      } else {
        general.push(pt);
      }
    }

    const xMin =
      rangeMode === 'core'
        ? CORE_MIN_PERIOD
        : Number.isFinite(minP)
        ? Math.max(0.05, 10 ** Math.floor(Math.log10(minP)))
        : 0.1;
    const xMax =
      rangeMode === 'core'
        ? CORE_MAX_PERIOD
        : maxP > 0
        ? Math.max(10000, 10 ** Math.ceil(Math.log10(maxP)))
        : 100000;

    const yMin = Number.isFinite(minR) ? Math.min(0.3, Math.max(0.1, minR * 0.8)) : 0.3;
    const yMax = maxR > 0 ? Math.max(30, maxR * 1.2) : 40;

    const candidateXTicks = [0.1, 1, 10, 100, 1000, 10000, 100000, 1000000, 10000000];
    const candidateYTicks = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

    return {
      generalPoints: general,
      hzPoints: hz,
      earthHzPoints: earthHz,
      visibleCount: shown,
      outlierCount: outliers,
      xDomain: [xMin, xMax] as [number, number],
      yDomain: [yMin, yMax] as [number, number],
      xTicks: computeLogTicks(xMin, xMax, candidateXTicks),
      yTicks: computeLogTicks(yMin, yMax, candidateYTicks),
    };
  }, [points, rangeMode]);

  const handlePointClick = (entry: { payload?: PlanetPlotPoint } | PlanetPlotPoint) => {
    const pt = 'payload' in entry && entry.payload ? entry.payload : (entry as PlanetPlotPoint);
    if (pt?.pl_name) {
      onSelectPlanet(pt.pl_name);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100 tracking-wide">
            Orbital Period vs. Planetary Radius (Log-Log Population)
          </h3>
          <p className="text-xs text-slate-400">
            Highlighting estimated Habitable Zone worlds and Earth-sized candidates (0.5–1.8 R⊕)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
          <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950/80 p-0.5">
            <button
              type="button"
              onClick={() => setRangeMode('core')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                rangeMode === 'core'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Core Window (0.1–10k d)
            </button>
            <button
              type="button"
              onClick={() => setRangeMode('full')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                rangeMode === 'full'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Full Range (All Orbits)
            </button>
          </div>

          {rangeMode === 'core' && outlierCount > 0 && (
            <button
              type="button"
              onClick={() => setRangeMode('full')}
              title="Switch to Full Range to view wide-orbit or ultra-short-period outliers"
              className="rounded-full border border-slate-700 bg-slate-900/80 px-2.5 py-0.5 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
            >
              {outlierCount.toLocaleString()} wide-orbit outliers
            </button>
          )}

          <span>Plotted: {visibleCount.toLocaleString()}</span>
          {selectedPlanetName && (
            <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              Selected: {selectedPlanetName}
            </span>
          )}
        </div>
      </div>

      <div className="relative h-[400px] w-full">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-[#060a14]/60 backdrop-blur-[1px]">
            <span className="text-xs font-medium text-cyan-300 tracking-wider uppercase">
              Updating Telemetry Plot...
            </span>
          </div>
        )}
        {visibleCount === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-800 text-sm text-slate-400">
            <span>
              No confirmed planets match the current filter bounds
              {rangeMode === 'core' && outlierCount > 0
                ? ' inside 0.1–10k days.'
                : ' with valid period and radius.'}
            </span>
            {rangeMode === 'core' && outlierCount > 0 && (
              <button
                type="button"
                onClick={() => setRangeMode('full')}
                className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-3 py-1 text-xs text-cyan-200 hover:bg-cyan-500/25"
              >
                Show {outlierCount} planets in Full Range
              </button>
            )}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 14, right: 20, bottom: 28, left: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" opacity={0.6} />
              <XAxis
                type="number"
                dataKey="pl_orbper"
                name="Orbital Period"
                scale="log"
                domain={xDomain}
                ticks={xTicks}
                allowDataOverflow
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                tickFormatter={formatPeriodTick}
                label={{
                  value: 'Orbital Period (days, log scale)',
                  position: 'bottom',
                  offset: 8,
                  fill: '#94a3b8',
                  fontSize: 11,
                }}
              />
              <YAxis
                type="number"
                dataKey="pl_rade"
                name="Planet Radius"
                scale="log"
                domain={yDomain}
                ticks={yTicks}
                allowDataOverflow
                width={48}
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
              >
                <Label
                  value="Radius (R⊕)"
                  angle={-90}
                  position="insideLeft"
                  offset={4}
                  style={{ textAnchor: 'middle', fill: '#94a3b8', fontSize: 11 }}
                />
              </YAxis>
              <ZAxis range={[28, 28]} />
              <Tooltip
                cursor={{ strokeDasharray: '3 3', stroke: '#38bdf8' }}
                content={<CustomTooltip />}
              />
              <Legend
                verticalAlign="top"
                height={30}
                wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }}
              />
              <Scatter
                name="Confirmed Planets"
                data={generalPoints}
                fill="#38bdf8"
                fillOpacity={0.42}
                isAnimationActive={false}
                onClick={handlePointClick}
                className="cursor-pointer"
              />
              <Scatter
                name="Habitable Zone"
                data={hzPoints}
                fill="#10b981"
                fillOpacity={0.85}
                isAnimationActive={false}
                onClick={handlePointClick}
                className="cursor-pointer"
              />
              <Scatter
                name="Earth-Sized in HZ (0.5–1.8 R⊕)"
                data={earthHzPoints}
                fill="#fbbf24"
                stroke="#10b981"
                strokeWidth={2}
                fillOpacity={0.95}
                isAnimationActive={false}
                onClick={handlePointClick}
                className="cursor-pointer"
                shape={(props: unknown) => {
                  const { cx, cy, payload } = props as {
                    cx?: number;
                    cy?: number;
                    payload?: PlanetPlotPoint;
                  };
                  if (cx === undefined || cy === undefined) return <g />;
                  const isSelected = payload?.pl_name === selectedPlanetName;
                  return (
                    <g className="cursor-pointer">
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSelected ? 9 : 6.5}
                        fill="rgba(251, 191, 36, 0.18)"
                        stroke="#fbbf24"
                        strokeWidth={isSelected ? 2 : 1.25}
                      />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSelected ? 4.5 : 3.5}
                        fill="#10b981"
                      />
                    </g>
                  );
                }}
              />
            </ScatterChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
