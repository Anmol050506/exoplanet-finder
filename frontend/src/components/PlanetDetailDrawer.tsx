import React, { useEffect, useState } from 'react';
import { Compass, Globe2, Orbit, Sparkles, Sun, X } from 'lucide-react';
import { fetchPlanetDetail } from '../api/client';
import type { PlanetRecord } from '../types/api';
import { LightCurveViewer } from './LightCurveViewer';

interface PlanetDetailDrawerProps {
  planetName: string | null;
  initialPlanet?: PlanetRecord | null;
  onClose: () => void;
}

function fmt(value: number | null | undefined, unit = '', decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const formatted =
    Math.abs(value) >= 1000
      ? value.toLocaleString(undefined, { maximumFractionDigits: 1 })
      : value.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
}

export const PlanetDetailDrawer: React.FC<PlanetDetailDrawerProps> = ({
  planetName,
  initialPlanet,
  onClose,
}) => {
  const [planet, setPlanet] = useState<PlanetRecord | null>(initialPlanet ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!planetName) {
      setPlanet(null);
      return;
    }
    setPlanet(initialPlanet ?? null);
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchPlanetDetail(planetName)
      .then((data) => {
        if (!cancelled) setPlanet(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load planet telemetry.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [planetName, initialPlanet]);

  useEffect(() => {
    if (!planetName) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [planetName, onClose]);

  if (!planetName) return null;

  const distLightYears =
    planet?.sy_dist !== null && planet?.sy_dist !== undefined
      ? planet.sy_dist * 3.26156
      : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div className="flex-1" onClick={onClose} />
      <aside className="relative h-full w-full max-w-xl overflow-y-auto border-l border-slate-800 bg-[#090f1d] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-widest text-cyan-400">
              NASA pscomppars Telemetry
            </div>
            <h2 className="mt-1 text-xl font-bold text-slate-100">{planetName}</h2>
            <p className="text-xs text-slate-400">
              Host Star: <span className="text-slate-200">{planet?.hostname ?? '—'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close planet drawer"
            className="rounded-lg border border-slate-800 bg-slate-900/80 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading && !planet && (
          <div className="py-12 text-center text-sm text-slate-400">
            Loading NASA telemetry...
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {planet && (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap gap-2">
              {planet.in_habitable_zone ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Estimated Habitable Zone
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-800/70 px-3 py-1 text-xs text-slate-300">
                  Outside Optimistic HZ
                </span>
              )}
              {planet.is_earth_sized && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-300">
                  <Globe2 className="h-3.5 w-3.5" />
                  Earth-Sized (0.5–1.8 R⊕)
                </span>
              )}
            </div>

            <section className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <Orbit className="h-3.5 w-3.5 text-cyan-400" />
                Planetary Parameters
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div>
                  <dt className="text-slate-400">Radius</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.pl_rade, 'R⊕')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Mass</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.pl_bmasse, 'M⊕')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Orbital Period</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.pl_orbper, 'days')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Equilibrium Temp</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.pl_eqt, 'K', 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Insolation Flux</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.pl_insol, 'F⊕')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Discovery Year</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {planet.disc_year ?? '—'}
                  </dd>
                </div>
              </dl>
              <div className="mt-3 border-t border-slate-800 pt-2.5 text-xs text-slate-400">
                Discovery Method:{' '}
                <span className="font-medium text-slate-200">
                  {planet.discoverymethod ?? '—'}
                </span>
              </div>
            </section>

            <section className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                Host Star &amp; Distance
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div>
                  <dt className="text-slate-400">Stellar Temp (Teff)</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.st_teff, 'K', 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Stellar Radius</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.st_rad, 'R☉')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">System Distance</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(planet.sy_dist, 'pc')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Light Travel</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-100">
                    {fmt(distLightYears, 'ly', 1)}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <Compass className="h-3.5 w-3.5 text-indigo-400" />
                Celestial Coordinates (ICRS)
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div>
                  <span className="text-slate-400">Right Ascension:</span>{' '}
                  <span className="font-medium text-slate-200">{fmt(planet.ra, '°', 4)}</span>
                </div>
                <div>
                  <span className="text-slate-400">Declination:</span>{' '}
                  <span className="font-medium text-slate-200">{fmt(planet.dec, '°', 4)}</span>
                </div>
              </div>
            </section>

            <LightCurveViewer
              target={planet.hostname ?? planet.pl_name}
              period={planet.pl_orbper}
              ra={planet.ra}
              dec={planet.dec}
              subtitle={`Target: ${planet.hostname ?? planet.pl_name}${
                planet.pl_orbper ? ` · P = ${planet.pl_orbper.toFixed(3)} d` : ''
              }`}
            />
          </div>
        )}
      </aside>
    </div>
  );
};
