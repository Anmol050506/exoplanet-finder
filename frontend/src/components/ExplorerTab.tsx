import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Filter,
  Globe2,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { fetchPlanets } from '../api/client';
import type { PlanetFilters, PlanetRecord, PlanetsResponse } from '../types/api';
import { PlanetDetailDrawer } from './PlanetDetailDrawer';
import { PlanetScatterPlot } from './PlanetScatterPlot';

const INITIAL_FILTERS: PlanetFilters = {
  search: '',
  discoverymethod: 'ALL',
  min_radius: '',
  max_radius: '',
  min_period: '',
  max_period: '',
  min_teff: '',
  max_teff: '',
  min_dist: '',
  max_dist: '',
  habitable_only: false,
  sort_by: 'pl_name',
  sort_order: 'asc',
  page: 1,
  page_size: 25,
};

function fmtCell(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value >= 1000
    ? value.toLocaleString(undefined, { maximumFractionDigits: 1 })
    : value.toFixed(digits);
}

export const ExplorerTab: React.FC<{ refreshTick?: number }> = ({
  refreshTick = 0,
}) => {
  const [filters, setFilters] = useState<PlanetFilters>(INITIAL_FILTERS);
  const [debouncedFilters, setDebouncedFilters] = useState<PlanetFilters>(INITIAL_FILTERS);
  const [data, setData] = useState<PlanetsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlanetName, setSelectedPlanetName] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedFilters(filters);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [filters]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchPlanets(debouncedFilters, controller.signal)
      .then((res) => {
        setData(res);
      })
      .catch((err: unknown) => {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load NASA planets.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [debouncedFilters, refreshTick]);

  const selectedPlanetRecord: PlanetRecord | null = useMemo(() => {
    if (!selectedPlanetName || !data) return null;
    return data.items.find((item) => item.pl_name === selectedPlanetName) ?? null;
  }, [selectedPlanetName, data]);

  const updateFilter = <K extends keyof PlanetFilters>(key: K, value: PlanetFilters[K]) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      page: key === 'page' || key === 'page_size' ? (value as number) : 1,
    }));
  };

  const toggleSort = (col: string) => {
    setFilters((prev) => ({
      ...prev,
      sort_by: col,
      sort_order: prev.sort_by === col && prev.sort_order === 'asc' ? 'desc' : 'asc',
      page: 1,
    }));
  };

  const resetFilters = () => {
    setFilters(INITIAL_FILTERS);
  };

  const stats = data?.stats;

  return (
    <div className="space-y-5">
      {/* KPI Telemetry Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Confirmed Planets Matched
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-100 tabular-nums">
            {stats ? stats.total_count.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Years:{' '}
            {stats?.min_disc_year && stats?.max_disc_year
              ? `${stats.min_disc_year}–${stats.max_disc_year}`
              : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-emerald-500/25 bg-[#0b1222]/90 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-emerald-300">
            <span>Habitable Zone (Est.)</span>
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-300 tabular-nums">
            {stats ? stats.habitable_count.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400">Kopparapu flux window</div>
        </div>

        <div className="rounded-xl border border-amber-500/25 bg-[#0b1222]/90 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-amber-300">
            <span>Earth-Sized in HZ</span>
            <Globe2 className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-300 tabular-nums">
            {stats ? stats.earth_sized_hz_count.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400">0.5 – 1.8 R⊕ inside HZ</div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Median Telemetry
          </div>
          <div className="mt-1.5 text-2xl font-bold text-cyan-300 tabular-nums">
            {stats?.median_radius !== null && stats?.median_radius !== undefined
              ? `${stats.median_radius.toFixed(2)} R⊕`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Median Distance:{' '}
            {stats?.median_distance !== null && stats?.median_distance !== undefined
              ? `${stats.median_distance.toFixed(1)} pc`
              : '—'}
          </div>
        </div>
      </div>

      {/* Main Split: Filter Rail + Plot & Table */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Filter Rail */}
        <aside className="xl:col-span-3 space-y-4 rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4 h-fit">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
              <Filter className="h-3.5 w-3.5 text-cyan-400" />
              Telemetry Filters
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          {/* Search */}
          <div>
            <label
              htmlFor="planet-search"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Search Planet or Host Star
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                id="planet-search"
                type="text"
                value={filters.search}
                onChange={(e) => updateFilter('search', e.target.value)}
                placeholder="e.g. Kepler-442, TRAPPIST..."
                className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 py-2 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Habitable Zone Toggle */}
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-emerald-300">
                  Habitable Zone Only
                </div>
                <div className="text-[11px] text-slate-400">
                  Kopparapu insolation flux estimate
                </div>
              </div>
              <input
                type="checkbox"
                checked={filters.habitable_only}
                onChange={(e) => updateFilter('habitable_only', e.target.checked)}
                aria-label="Habitable Zone Only"
                className="h-4 w-4 accent-emerald-500 cursor-pointer"
              />
            </label>
          </div>

          {/* Discovery Method */}
          <div>
            <label
              htmlFor="discovery-method"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Discovery Method
            </label>
            <select
              id="discovery-method"
              value={filters.discoverymethod}
              onChange={(e) => updateFilter('discoverymethod', e.target.value)}
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="ALL">All Discovery Methods</option>
              {stats?.discovery_methods.map((item) => (
                <option key={item.method} value={item.method}>
                  {item.method} ({item.count.toLocaleString()})
                </option>
              ))}
            </select>
          </div>

          {/* Numeric Ranges */}
          <div className="space-y-3 pt-1">
            <div>
              <div className="mb-1 text-xs font-medium text-slate-300">
                Planet Radius (R⊕)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="any"
                  placeholder="Min"
                  aria-label="Min Planet Radius"
                  value={filters.min_radius}
                  onChange={(e) => updateFilter('min_radius', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                <input
                  type="number"
                  step="any"
                  placeholder="Max"
                  aria-label="Max Planet Radius"
                  value={filters.max_radius}
                  onChange={(e) => updateFilter('max_radius', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-slate-300">
                Orbital Period (days)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="any"
                  placeholder="Min"
                  aria-label="Min Orbital Period"
                  value={filters.min_period}
                  onChange={(e) => updateFilter('min_period', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                <input
                  type="number"
                  step="any"
                  placeholder="Max"
                  aria-label="Max Orbital Period"
                  value={filters.max_period}
                  onChange={(e) => updateFilter('max_period', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-slate-300">
                Stellar Temperature (Teff, K)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="any"
                  placeholder="Min"
                  aria-label="Min Stellar Temperature"
                  value={filters.min_teff}
                  onChange={(e) => updateFilter('min_teff', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                <input
                  type="number"
                  step="any"
                  placeholder="Max"
                  aria-label="Max Stellar Temperature"
                  value={filters.max_teff}
                  onChange={(e) => updateFilter('max_teff', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-slate-300">
                Distance (parsecs)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="any"
                  placeholder="Min"
                  aria-label="Min Distance"
                  value={filters.min_dist}
                  onChange={(e) => updateFilter('min_dist', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                <input
                  type="number"
                  step="any"
                  placeholder="Max"
                  aria-label="Max Distance"
                  value={filters.max_dist}
                  onChange={(e) => updateFilter('max_dist', e.target.value)}
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </aside>

        {/* Main Telemetry View */}
        <div className="xl:col-span-9 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
              {error}
            </div>
          )}

          <PlanetScatterPlot
            points={data?.plot_points ?? []}
            selectedPlanetName={selectedPlanetName}
            onSelectPlanet={setSelectedPlanetName}
            loading={loading}
          />

          {/* Paginated Table */}
          <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 shadow-lg overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Confirmed Exoplanets Catalog
                </h3>
                <p className="text-xs text-slate-400">
                  Click any row to open the full NASA pscomppars telemetry drawer
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-300 tabular-nums">
                <span>
                  Page {data?.page ?? 1} of {data?.total_pages ?? 1}
                </span>
                <button
                  type="button"
                  disabled={!data || data.page <= 1}
                  onClick={() => updateFilter('page', Math.max(1, (data?.page ?? 1) - 1))}
                  className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!data || data.page >= data.total_pages}
                  onClick={() =>
                    updateFilter(
                      'page',
                      Math.min(data?.total_pages ?? 1, (data?.page ?? 1) + 1),
                    )
                  }
                  className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    {[
                      { key: 'pl_name', label: 'Planet' },
                      { key: 'hostname', label: 'Host' },
                      { key: 'discoverymethod', label: 'Method' },
                      { key: 'disc_year', label: 'Year' },
                      { key: 'pl_rade', label: 'Radius (R⊕)' },
                      { key: 'pl_orbper', label: 'Period (d)' },
                      { key: 'pl_eqt', label: 'Teq (K)' },
                      { key: 'st_teff', label: 'Star Teff (K)' },
                      { key: 'sy_dist', label: 'Dist (pc)' },
                    ].map((col) => (
                      <th key={col.key} className="px-3 py-2.5 font-medium">
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className="inline-flex items-center gap-1 hover:text-cyan-300"
                        >
                          {col.label}
                          <ArrowDownUp className="h-3 w-3 opacity-60" />
                        </button>
                      </th>
                    ))}
                    <th className="px-3 py-2.5 font-medium">Zone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 tabular-nums">
                  {(data?.items ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-400">
                        {loading ? 'Querying NASA archive cache...' : 'No matching planets.'}
                      </td>
                    </tr>
                  ) : (
                    data?.items.map((planet) => (
                      <tr
                        key={planet.pl_name}
                        onClick={() => setSelectedPlanetName(planet.pl_name)}
                        className={`cursor-pointer transition-colors hover:bg-slate-800/60 ${
                          selectedPlanetName === planet.pl_name ? 'bg-cyan-500/10' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 font-semibold text-cyan-300">
                          {planet.pl_name}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">{planet.hostname ?? '—'}</td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {planet.discoverymethod ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-400">{planet.disc_year ?? '—'}</td>
                        <td className="px-3 py-2.5 text-slate-200">{fmtCell(planet.pl_rade)}</td>
                        <td className="px-3 py-2.5 text-slate-200">{fmtCell(planet.pl_orbper)}</td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {planet.pl_eqt !== null ? Math.round(planet.pl_eqt) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {planet.st_teff !== null ? Math.round(planet.st_teff) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">{fmtCell(planet.sy_dist, 1)}</td>
                        <td className="px-3 py-2.5">
                          {planet.in_habitable_zone ? (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                planet.is_earth_sized
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              }`}
                            >
                              {planet.is_earth_sized ? 'Earth HZ' : 'HZ'}
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <PlanetDetailDrawer
        planetName={selectedPlanetName}
        initialPlanet={selectedPlanetRecord}
        onClose={() => setSelectedPlanetName(null)}
      />
    </div>
  );
};
