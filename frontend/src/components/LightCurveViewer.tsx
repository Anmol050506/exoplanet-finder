import React, { useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, Database, Loader2, Telescope } from 'lucide-react';
import {
  CartesianGrid,
  Label,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { fetchLightCurve } from '../api/client';
import type {
  LightCurveMission,
  LightCurvePoint,
  LightCurveResponse,
} from '../types/api';

interface LightCurveViewerProps {
  target: string | null;
  period?: number | null;
  ra?: number | null;
  dec?: number | null;
  subtitle?: string;
}

type ViewMode = 'folded' | 'raw';

interface FluxTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: { x: number; flux: number } }>;
  isFolded: boolean;
  timeUnit: string;
}

const FluxTooltip: React.FC<FluxTooltipProps> = ({
  active,
  payload,
  isFolded,
  timeUnit,
}) => {
  if (!active || !payload || !payload[0]?.payload) return null;
  const pt = payload[0].payload;
  return (
    <div className="rounded-lg border border-slate-700/80 bg-[#090f1d]/95 p-2.5 text-xs shadow-xl tabular-nums">
      <div className="text-slate-300">
        {isFolded ? 'Orbital Phase' : timeUnit}:{' '}
        <span className="font-semibold text-cyan-300">{pt.x.toFixed(4)}</span>
      </div>
      <div className="text-slate-300">
        Normalized Flux:{' '}
        <span className="font-semibold text-emerald-300">{pt.flux.toFixed(5)}</span>
      </div>
    </div>
  );
};

function computeFluxDomain(values: number[]): [number, number] {
  if (values.length === 0) return [0.99, 1.01];
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const v of values) {
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const span = Math.max(0.001, maxVal - minVal);
  const pad = span * 0.14;
  return [Number((minVal - pad).toFixed(5)), Number((maxVal + pad).toFixed(5))];
}

export const LightCurveViewer: React.FC<LightCurveViewerProps> = ({
  target,
  period,
  ra,
  dec,
  subtitle,
}) => {
  const [mission, setMission] = useState<LightCurveMission>('auto');
  const [viewMode, setViewMode] = useState<ViewMode>('folded');
  const [data, setData] = useState<LightCurveResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    setLoading(false);
    setViewMode(period && period > 0 ? 'folded' : 'raw');
  }, [target, period, ra, dec]);

  const loadLightCurve = async (missionOverride?: LightCurveMission) => {
    if (!target) return;
    const chosenMission = missionOverride ?? mission;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchLightCurve(target, period, chosenMission, { ra, dec });
      setData(res);
      const coverage = res.metadata?.phase_coverage_ratio ?? null;
      const sufficientCoverage = coverage === null || coverage >= 0.35;
      if (res.phase_folded.length > 0 && sufficientCoverage) {
        setViewMode('folded');
      } else {
        setViewMode('raw');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch NASA light curve.');
    } finally {
      setLoading(false);
    }
  };

  const handleMissionChange = (nextMission: LightCurveMission) => {
    setMission(nextMission);
    if (data !== null) {
      void loadLightCurve(nextMission);
    }
  };

  const hasFolded = (data?.phase_folded.length ?? 0) > 0;
  const activeMode: ViewMode = viewMode === 'folded' && hasFolded ? 'folded' : 'raw';

  const { activeScatterPoints, binnedOverlayPoints, yDomain } = useMemo(() => {
    if (!data || !data.available) {
      return {
        activeScatterPoints: [] as LightCurvePoint[],
        binnedOverlayPoints: [] as Array<{ x: number; flux: number }>,
        yDomain: [0.99, 1.01] as [number, number],
      };
    }

    if (activeMode === 'folded') {
      const binned = data.phase_binned.map((pt) => ({ x: pt.phase, flux: pt.flux }));
      const allFlux = data.phase_folded
        .map((p) => p.flux)
        .concat(binned.map((p) => p.flux));
      return {
        activeScatterPoints: data.phase_folded,
        binnedOverlayPoints: binned,
        yDomain: computeFluxDomain(allFlux),
      };
    }

    const allFlux = data.raw_series.map((p) => p.flux);
    return {
      activeScatterPoints: data.raw_series,
      binnedOverlayPoints: [],
      yDomain: computeFluxDomain(allFlux),
    };
  }, [data, activeMode]);

  if (!target) return null;

  return (
    <section className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <Telescope className="h-3.5 w-3.5 text-cyan-400" />
            NASA MAST Photometry Light Curve
          </div>
          {subtitle && <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Light curve mission"
            value={mission}
            onChange={(e) => handleMissionChange(e.target.value as LightCurveMission)}
            disabled={loading}
            className="rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="auto">Auto (Kepler / TESS)</option>
            <option value="TESS">TESS</option>
            <option value="Kepler">Kepler</option>
          </select>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLightCurve()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Querying MAST...
              </>
            ) : (
              <>
                <Activity className="h-3.5 w-3.5" />
                {data ? 'Reload Light Curve' : 'Fetch NASA Light Curve'}
              </>
            )}
          </button>
        </div>
      </div>

      {!data && !loading && !error && (
        <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/40 px-4 py-5 text-center text-xs text-slate-400">
          On-demand archival photometry for{' '}
          <span className="font-medium text-slate-200">{target}</span>. Click{' '}
          <span className="text-cyan-300">Fetch NASA Light Curve</span> to download a single TESS or Kepler sector/quarter from MAST.
        </div>
      )}

      {loading && (
        <div className="flex h-52 flex-col items-center justify-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 text-xs text-cyan-300">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Fetching archival FITS photometry from NASA MAST...</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {data && !loading && !data.available && (
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300">
          <div className="font-semibold text-slate-200">No Archival Light Curve Available</div>
          <p className="mt-1 text-slate-400">
            {data.message ??
              'No TESS or Kepler light curve found in MAST for this target.'}
          </p>
        </div>
      )}

      {data && !loading && data.available && data.metadata && (
        <div className="space-y-3">
          {/* Metadata Pills + Mode Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
              <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 font-semibold text-cyan-200">
                {data.metadata.mission}
              </span>
              {data.metadata.author &&
                data.metadata.author.trim().toLowerCase() !==
                  data.metadata.mission.trim().toLowerCase() && (
                  <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-slate-200">
                    {data.metadata.author}
                  </span>
                )}
              {data.metadata.sector_or_quarter && (
                <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-slate-200">
                  {data.metadata.sector_or_quarter}
                </span>
              )}
              {data.metadata.cadence && (
                <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-slate-300">
                  Cadence: {data.metadata.cadence}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-300">
                <Database className="h-3 w-3" />
                {data.cached ? 'Cached JSON' : 'MAST Live'}
              </span>
              {activeMode === 'folded' &&
                data.metadata.phase_coverage_ratio !== null &&
                data.metadata.phase_coverage_ratio < 0.35 && (
                  <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-amber-200">
                    Partial orbit coverage (~
                    {Math.round(data.metadata.phase_coverage_ratio * 100)}% of period)
                  </span>
                )}
            </div>

            {hasFolded && (
              <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950/80 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setViewMode('folded')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    activeMode === 'folded'
                      ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Phase-Folded Transit
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    activeMode === 'raw'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Raw Flux
                </button>
              </div>
            )}
          </div>

          <div className="h-[240px] w-full rounded-lg border border-slate-800/80 bg-[#060a14]/70 p-2">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, bottom: 22, left: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" opacity={0.55} />
                <XAxis
                  type="number"
                  dataKey="x"
                  domain={activeMode === 'folded' ? [-0.5, 0.5] : ['auto', 'auto']}
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  tickFormatter={(v: number) =>
                    activeMode === 'folded' ? v.toFixed(2) : v.toFixed(1)
                  }
                >
                  <Label
                    value={
                      activeMode === 'folded'
                        ? `Orbital Phase (P = ${data.period?.toFixed(3) ?? '?'} d)`
                        : data.metadata.time_unit
                    }
                    position="bottom"
                    offset={4}
                    style={{ fill: '#94a3b8', fontSize: 10 }}
                  />
                </XAxis>
                <YAxis
                  type="number"
                  dataKey="flux"
                  domain={yDomain}
                  width={56}
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  tickFormatter={(v: number) => v.toFixed(4)}
                >
                  <Label
                    value="Norm. Flux"
                    angle={-90}
                    position="insideLeft"
                    offset={2}
                    style={{ textAnchor: 'middle', fill: '#94a3b8', fontSize: 10 }}
                  />
                </YAxis>
                <ZAxis range={[12, 12]} />
                <ReferenceLine y={1} stroke="#475569" strokeDasharray="3 3" />
                {activeMode === 'folded' && (
                  <ReferenceLine x={0} stroke="#f59e0b" strokeDasharray="3 3" opacity={0.65} />
                )}
                <Tooltip
                  content={
                    <FluxTooltip
                      isFolded={activeMode === 'folded'}
                      timeUnit={data.metadata.time_unit}
                    />
                  }
                />
                <Scatter
                  name={activeMode === 'folded' ? 'Folded Flux' : 'Normalized Flux'}
                  data={activeScatterPoints}
                  fill="#38bdf8"
                  isAnimationActive={false}
                  shape={(props: unknown) => {
                    const { cx, cy } = props as { cx?: number; cy?: number };
                    if (cx === undefined || cy === undefined) return <g />;
                    return (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={activeMode === 'folded' ? 1.8 : 1.9}
                        fill="#38bdf8"
                        fillOpacity={activeMode === 'folded' ? 0.35 : 0.72}
                      />
                    );
                  }}
                />
                {activeMode === 'folded' && binnedOverlayPoints.length > 0 && (
                  <Scatter
                    name="Binned Transit Curve"
                    data={binnedOverlayPoints}
                    fill="#fbbf24"
                    line={{ stroke: '#fbbf24', strokeWidth: 2.25 }}
                    lineType="joint"
                    isAnimationActive={false}
                    shape={(props: unknown) => {
                      const { cx, cy } = props as { cx?: number; cy?: number };
                      if (cx === undefined || cy === undefined) return <g />;
                      return <circle cx={cx} cy={cy} r={2} fill="#fbbf24" />;
                    }}
                  />
                )}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
};
