# AGENTS.md — Exoplanet Finder Conventions

## Workspace Layout
- `backend/`: Python 3.12 + FastAPI + pandas + scikit-learn + joblib + httpx + lightkurve + pytest.
  - `app/config.py`: Paths, NASA TAP URL (`https://exoplanetarchive.ipac.caltech.edu/TAP/sync`), exact column lists, light curve cache directory (`backend/data_cache/lightcurves/`), and Habitable Zone constants.
  - `app/services/nasa_tap.py`: ADQL builders, live TAP CSV downloaders, and atomic CSV cache persistence in `backend/data_cache/`.
  - `app/services/planets.py`: Kopparapu Habitable Zone estimation, filtering, summary stats, and JSON-safe NaN sanitization (`None` in JSON).
  - `app/services/ml_model.py`: `SimpleImputer(strategy="median")` + `HistGradientBoostingClassifier` pipeline persisted to `backend/models/koi_classifier.joblib`, plus local perturbation feature attributions.
  - `app/services/lightcurve.py`: On-demand NASA MAST photometry retrieval via `lightkurve` (single sector/quarter download, upward `>5σ` outlier cleaning, downsampling, phase folding & binning, JSON caching under `backend/data_cache/lightcurves/`).
  - `app/routers/`: REST handlers (`planets.py`, `candidates.py`, `predict.py`, `lightcurve.py`, `system.py`).
  - `tests/`: Unit & API tests (mocked data is permitted only here).
- `frontend/`: React + TypeScript + Vite + Tailwind CSS v4 + Recharts + Lucide icons.
  - `src/api/client.ts`: Typed HTTP client targeting `/api/*`.
  - `src/components/`: UI components (`ExplorerTab`, `PlanetScatterPlot`, `PlanetDetailDrawer`, `LightCurveViewer`, `CandidateFinderTab`, `ProbabilityGauge`, `FeatureContributionsChart`).

## Key Engineering Rules
1. **No Hardcoded Mock Data in Production**: All planet and KOI datasets must come from the live NASA Exoplanet Archive TAP API (`pscomppars` and `cumulative`) cached under `backend/data_cache/`. Mock fixtures belong strictly under `backend/tests/`.
2. **NaN / Infinity Safety**: Every numeric response from FastAPI must pass through `app/utils.py` (`clean_float`, `sanitize_dataframe_records`) so raw `NaN`/`Inf` never leak into JSON. ML pipelines must retain `SimpleImputer` so partial or missing inputs succeed cleanly.
3. **Charts & Dark Telemetry UI**: Use Recharts with `isAnimationActive={false}` for large scatter datasets (`PlanetScatterPlot`) so SVG rendering stays crisp and responsive across thousands of points.

## Commands
- Backend tests: `cd backend && .\.venv\Scripts\python.exe -m pytest`
- Backend dev server: `cd backend && .\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000`
- Frontend install: `cd frontend && corepack pnpm install` (or `npm install`)
- Frontend build check: `cd frontend && corepack pnpm run build` (or `npm run build`)
- Frontend dev server: `cd frontend && corepack pnpm run dev` (or `npm run dev`)
