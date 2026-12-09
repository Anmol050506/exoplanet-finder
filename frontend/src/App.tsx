import { useEffect, useState } from 'react';
import { Activity, Database, RefreshCw, Sparkles, Telescope } from 'lucide-react';
import { fetchHealth, refreshNasaCache } from './api/client';
import { CandidateFinderTab } from './components/CandidateFinderTab';
import { ExplorerTab } from './components/ExplorerTab';
import type { HealthResponse } from './types/api';

type ActiveTab = 'explorer' | 'finder';

function formatTimestamp(iso?: string | null): string {
  if (!iso) return 'Not cached';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('explorer');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadHealth = () => {
    fetchHealth()
      .then(setHealth)
      .catch(() => {
        // backend may still be booting
      });
  };

  useEffect(() => {
    let active = true;
    let wasInitializing = false;

    const poll = () => {
      fetchHealth()
        .then((res) => {
          if (!active) return;
          setHealth(res);
          const isReady = res.ready ?? (res.planets_loaded && res.model_loaded);
          if (!isReady) {
            wasInitializing = true;
            window.setTimeout(poll, 3000);
          } else if (wasInitializing) {
            wasInitializing = false;
            setRefreshTick((t) => t + 1);
          }
        })
        .catch(() => {
          if (active) {
            wasInitializing = true;
            window.setTimeout(poll, 3000);
          }
        });
    };

    poll();
    return () => {
      active = false;
    };
  }, []);

  const handleRefreshCache = async () => {
    setRefreshing(true);
    setRefreshMessage(null);
    try {
      const res = await refreshNasaCache(true);
      setRefreshMessage(
        `Synced ${res.pscomppars_rows.toLocaleString()} planets & ${res.koi_rows.toLocaleString()} KOIs from NASA TAP`,
      );
      setRefreshTick((t) => t + 1);
      loadHealth();
    } catch (err: unknown) {
      setRefreshMessage(
        err instanceof Error ? `Refresh failed: ${err.message}` : 'Refresh failed.',
      );
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060a14]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-300">
              <Telescope className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-100">
                  EXOPLANET FINDER
                </h1>
                <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-cyan-300">
                  NASA TAP
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Confirmed Worlds Telemetry &amp; Kepler KOI ML Classifier
              </p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('explorer')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'explorer'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Exoplanet Explorer
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('finder')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'finder'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              ML Candidate Finder
            </button>
          </nav>

          {/* Cache Telemetry & Refresh */}
          <div className="flex items-center gap-3 text-xs">
            <div className="hidden md:flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-slate-300 tabular-nums">
              <Database className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                {health?.planets_count ? `${health.planets_count.toLocaleString()} planets` : 'Syncing...'}
              </span>
              <span className="text-slate-600">|</span>
              <span className="text-slate-400">
                {formatTimestamp(health?.cache_meta?.last_refreshed_utc)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleRefreshCache()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Syncing NASA...' : 'Refresh NASA Cache'}
            </button>
          </div>
        </div>

        {refreshMessage && (
          <div className="border-t border-slate-800/80 bg-cyan-950/30 px-4 py-1.5 text-center text-xs text-cyan-200">
            {refreshMessage}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {activeTab === 'explorer' ? (
          <ExplorerTab refreshTick={refreshTick} />
        ) : (
          <CandidateFinderTab refreshTick={refreshTick} />
        )}
      </main>
    </div>
  );
}

export default App;
