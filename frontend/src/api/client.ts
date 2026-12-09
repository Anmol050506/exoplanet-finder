import type {
  CacheRefreshResponse,
  CandidatesResponse,
  CsvPredictResponse,
  HealthResponse,
  LightCurveMission,
  LightCurveResponse,
  ModelMetricsResponse,
  PlanetFilters,
  PlanetRecord,
  PlanetsResponse,
  PredictRequest,
  PredictResponse,
} from '../types/api';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function handleJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === 'string') {
        detail = errBody.detail;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(apiUrl('/api/health'));
  return handleJson<HealthResponse>(res);
}

export async function fetchPlanets(
  filters: PlanetFilters,
  signal?: AbortSignal,
): Promise<PlanetsResponse> {
  const params = new URLSearchParams();
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.discoverymethod && filters.discoverymethod !== 'ALL') {
    params.set('discoverymethod', filters.discoverymethod);
  }
  if (filters.min_radius.trim()) params.set('min_radius', filters.min_radius.trim());
  if (filters.max_radius.trim()) params.set('max_radius', filters.max_radius.trim());
  if (filters.min_period.trim()) params.set('min_period', filters.min_period.trim());
  if (filters.max_period.trim()) params.set('max_period', filters.max_period.trim());
  if (filters.min_teff.trim()) params.set('min_teff', filters.min_teff.trim());
  if (filters.max_teff.trim()) params.set('max_teff', filters.max_teff.trim());
  if (filters.min_dist.trim()) params.set('min_dist', filters.min_dist.trim());
  if (filters.max_dist.trim()) params.set('max_dist', filters.max_dist.trim());
  if (filters.habitable_only) params.set('habitable_only', 'true');
  params.set('sort_by', filters.sort_by);
  params.set('sort_order', filters.sort_order);
  params.set('page', String(filters.page));
  params.set('page_size', String(filters.page_size));

  const res = await fetch(apiUrl(`/api/planets?${params.toString()}`), { signal });
  return handleJson<PlanetsResponse>(res);
}

export async function fetchPlanetDetail(plName: string): Promise<PlanetRecord> {
  const res = await fetch(apiUrl(`/api/planets/${encodeURIComponent(plName)}`));
  return handleJson<PlanetRecord>(res);
}

export async function fetchCandidates(
  search: string,
  page: number,
  pageSize = 30,
  signal?: AbortSignal,
): Promise<CandidatesResponse> {
  const params = new URLSearchParams({
    disposition: 'CANDIDATE',
    page: String(page),
    page_size: String(pageSize),
  });
  if (search.trim()) params.set('search', search.trim());

  const res = await fetch(apiUrl(`/api/candidates?${params.toString()}`), { signal });
  return handleJson<CandidatesResponse>(res);
}

export async function fetchModelMetrics(): Promise<ModelMetricsResponse> {
  const res = await fetch(apiUrl('/api/model-metrics'));
  return handleJson<ModelMetricsResponse>(res);
}

export async function predictCandidate(payload: PredictRequest): Promise<PredictResponse> {
  const res = await fetch(apiUrl('/api/predict'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<PredictResponse>(res);
}

export async function predictCsv(file: File): Promise<CsvPredictResponse> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(apiUrl('/api/predict/csv'), {
    method: 'POST',
    body: formData,
  });
  return handleJson<CsvPredictResponse>(res);
}

export async function refreshNasaCache(retrain = true): Promise<CacheRefreshResponse> {
  const res = await fetch(apiUrl(`/api/cache/refresh?retrain=${retrain}`), {
    method: 'POST',
  });
  return handleJson<CacheRefreshResponse>(res);
}

const LIGHTCURVE_TIMEOUT_MS = 85_000;

export async function fetchLightCurve(
  target: string,
  period?: number | null,
  mission: LightCurveMission = 'auto',
  coords?: { ra?: number | null; dec?: number | null },
  signal?: AbortSignal,
): Promise<LightCurveResponse> {
  const params = new URLSearchParams({
    target,
    mission,
  });
  if (period !== null && period !== undefined && Number.isFinite(period) && period > 0) {
    params.set('period', String(period));
  }
  if (
    coords?.ra !== null &&
    coords?.ra !== undefined &&
    Number.isFinite(coords.ra) &&
    coords?.dec !== null &&
    coords?.dec !== undefined &&
    Number.isFinite(coords.dec)
  ) {
    params.set('ra', String(coords.ra));
    params.set('dec', String(coords.dec));
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timeoutId = window.setTimeout(() => controller.abort(), LIGHTCURVE_TIMEOUT_MS);

  try {
    const res = await fetch(apiUrl(`/api/lightcurve?${params.toString()}`), {
      signal: controller.signal,
    });
    return handleJson<LightCurveResponse>(res);
  } catch (err: unknown) {
    if ((err as Error)?.name === 'AbortError' && !signal?.aborted) {
      throw new Error('NASA MAST light curve request timed out after 85 seconds.');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
