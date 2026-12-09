# Exoplanet Finder

![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)
![License](https://img.shields.io/badge/License-MIT-emerald)

A full-stack astronomical telemetry explorer, machine-learning transit candidate classifier, and archival photometry inspector powered by live open-source **NASA Exoplanet Archive TAP** and **MAST TESS/Kepler** data (zero paid APIs or API keys required).

> **Live Demo:** _Coming soon — deployable directly via the root `Dockerfile` (Hugging Face Spaces / Render) or split Vercel + FastAPI hosting._

---

## Key Capabilities

1. **Confirmed Exoplanets Explorer (`pscomppars`)**
   - Live query and local CSV caching of NASA's composite confirmed planets catalog.
   - Multi-dimensional filtering by planet/host search, discovery method, planetary radius ($R_\oplus$), orbital period (days), stellar effective temperature ($T_{\text{eff}}$), system distance (parsecs), and an estimated **Habitable Zone** toggle.
   - Interactive log-log scatter plot (**Orbital Period vs. Planetary Radius**) with **Core Window (`0.1–10k d`)** and **Full Range** modes, highlighting Habitable Zone worlds and Earth-sized targets ($0.5\text{–}1.8\,R_\oplus$).

2. **On-Demand NASA MAST Light Curve Viewer (`lightkurve`)**
   - Fetch real archival **Kepler** (`Kepler`) or **TESS** (`SPOC` / `QLP`) photometry on demand for any planet's host star or Kepler KOI (`KIC <kepid>`).
   - Automatic normalization, upward `>5σ` flare/cosmic-ray filtering (preserving deep transit dips), downsampling (`<= 800` points), and period-folded binned transit overlays with partial-orbit coverage detection.

3. **ML Exoplanet Candidate Finder (`cumulative`)**
   - Auto-trains and persists a `SimpleImputer(strategy="median")` + `HistGradientBoostingClassifier` pipeline (`backend/models/koi_classifier.joblib`) on NASA Kepler Objects of Interest (`CONFIRMED` vs. `FALSE POSITIVE`).
   - Score real unconfirmed `CANDIDATE` targets, tweak manual sliders (including missing/`NaN` parameters), or batch-classify uploaded CSV files with per-prediction local feature contributions ($\Delta P$ relative to KOI training medians).

---

## Screenshots

> Place exported screenshots under `docs/screenshots/` to populate the gallery below:

| Exoplanet Explorer & HZ Scatter | Kepler-7 b Phase-Folded Transit | ML KOI Candidate Classifier |
| :---: | :---: | :---: |
| ![Exoplanet Explorer](docs/screenshots/explorer.png) | ![Kepler Transit Light Curve](docs/screenshots/kepler-transit.png) | ![ML Candidate Classifier](docs/screenshots/ml-candidate.png) |

---

## Architecture

```mermaid
flowchart LR
    UI["React + Vite + Recharts UI<br/>(Explorer / LightCurveViewer / ML Finder)"]
    API["FastAPI Backend<br/>(Non-blocking lifespan + CORS)"]
    TAP["NASA Exoplanet Archive<br/>TAP /sync (pscomppars & cumulative)"]
    MAST["NASA MAST Archive<br/>(lightkurve single sector/quarter)"]
    ML["scikit-learn Pipeline<br/>SimpleImputer(median) + HistGradientBoosting"]
    CACHE["Local Disk Cache<br/>backend/data_cache/*.csv & lightcurves/*.json<br/>backend/models/koi_classifier.joblib"]

    UI -->|"/api/* (Vite proxy or VITE_API_BASE_URL)"| API
    API -->|"CSV fetch & refresh"| TAP
    API -->|"run_in_threadpool + 45s timeout"| MAST
    API -->|"Train / Predict / Attributions"| ML
    TAP --> CACHE
    MAST --> CACHE
    ML --> CACHE
```

---

## Key Engineering Decisions

- **Kopparapu Habitable Zone Window**: Estimates optimistic habitable-zone insolation boundaries (`Recent Venus` to `Early Mars`) dynamically from stellar $T_{\text{eff}}$ using Kopparapu et al. polynomial coefficients, falling back cleanly to conservative flux/equilibrium-temperature bounds when stellar parameters are absent.
- **Leak-Free 9-Feature KOI Pipeline with Imputation**: Trains strictly on physical transit & stellar observables (`koi_period`, `koi_duration`, `koi_depth`, `koi_prad`, `koi_teq`, `koi_insol`, `koi_model_snr`, `koi_steff`, `koi_srad`) wrapped with `SimpleImputer(strategy="median")` so partial manual entries and sparse CSV rows score without errors.
- **Non-Blocking MAST Downloads & Transit-Safe Cleaning**: Executes `lightkurve` network fetches inside `run_in_threadpool` with a 45s timeout, strips only upward `>5σ` spikes so real transits remain intact, and caches compact JSON payloads under `backend/data_cache/lightcurves/`.
- **Zero-Timeout Container Startup**: Warms the NASA TAP cache and KOI classifier in a background task during FastAPI `lifespan` startup so `GET /api/health` responds immediately for container orchestration checks.

---

## Local Development

### Prerequisites
- Python 3.12+
- Node.js 22+ (with Corepack / `pnpm` or `npm`)

### 1. Start the Backend

```bash
cd backend
python -m venv .venv
# Windows: .\.venv\Scripts\Activate.ps1  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

On first startup, the backend downloads live `pscomppars` and `cumulative` CSV tables into `backend/data_cache/` and trains `backend/models/koi_classifier.joblib`.

### 2. Start the Frontend

```bash
cd frontend
corepack enable
corepack pnpm install
corepack pnpm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` requests directly to `http://127.0.0.1:8000`.

### Environment Variables
- **Backend**:
  - `CORS_ORIGINS`: Comma-separated allowed origins (defaults to `http://127.0.0.1:5173,http://localhost:5173`; supports `*`).
  - `PORT`: Listening port in Docker deployments (defaults to `7860`).
- **Frontend** (see `frontend/.env.example`):
  - `VITE_API_BASE_URL`: Optional hosted backend URL for standalone frontend deployments (leave empty for local Vite proxy).

---

## Verification & Testing

```bash
# Backend unit & API tests
cd backend
pytest

# Frontend TypeScript check & production build
cd frontend
corepack pnpm run build
```

---

## Docker Deployment (Full-Stack Container)

Build and run a single container serving both `/api/*` and the built React SPA on port `7860`:

```bash
docker build -t exoplanet-finder .
docker run -p 7860:7860 exoplanet-finder
```

Then open `http://localhost:7860`.

---

## License

Released under the [MIT License](LICENSE).
