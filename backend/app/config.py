from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_CACHE_DIR = BASE_DIR / "data_cache"
LIGHTCURVE_CACHE_DIR = DATA_CACHE_DIR / "lightcurves"
MODELS_DIR = BASE_DIR / "models"

PSCOMPPARS_CACHE_PATH = DATA_CACHE_DIR / "pscomppars.csv"
KOI_CACHE_PATH = DATA_CACHE_DIR / "koi_cumulative.csv"
CACHE_META_PATH = DATA_CACHE_DIR / "cache_meta.json"
MODEL_PATH = MODELS_DIR / "koi_classifier.joblib"

NASA_TAP_URL = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"

PSCOMPPARS_COLUMNS: list[str] = [
    "pl_name",
    "hostname",
    "discoverymethod",
    "disc_year",
    "pl_orbper",
    "pl_rade",
    "pl_bmasse",
    "pl_eqt",
    "pl_insol",
    "sy_dist",
    "st_teff",
    "st_rad",
    "ra",
    "dec",
]

PSCOMPPARS_NUMERIC_COLS: list[str] = [
    "disc_year",
    "pl_orbper",
    "pl_rade",
    "pl_bmasse",
    "pl_eqt",
    "pl_insol",
    "sy_dist",
    "st_teff",
    "st_rad",
    "ra",
    "dec",
]

KOI_COLUMNS: list[str] = [
    "kepoi_name",
    "kepid",
    "kepler_name",
    "koi_disposition",
    "koi_period",
    "koi_duration",
    "koi_depth",
    "koi_prad",
    "koi_teq",
    "koi_insol",
    "koi_model_snr",
    "koi_steff",
    "koi_srad",
]

MODEL_FEATURES: list[str] = [
    "koi_period",
    "koi_duration",
    "koi_depth",
    "koi_prad",
    "koi_teq",
    "koi_insol",
    "koi_model_snr",
    "koi_steff",
    "koi_srad",
]

FEATURE_METADATA: dict[str, dict[str, str]] = {
    "koi_period": {"label": "Orbital Period", "unit": "days"},
    "koi_duration": {"label": "Transit Duration", "unit": "hours"},
    "koi_depth": {"label": "Transit Depth", "unit": "ppm"},
    "koi_prad": {"label": "Planetary Radius", "unit": "R⊕"},
    "koi_teq": {"label": "Equilibrium Temp", "unit": "K"},
    "koi_insol": {"label": "Insolation Flux", "unit": "F⊕"},
    "koi_model_snr": {"label": "Transit SNR", "unit": "SNR"},
    "koi_steff": {"label": "Stellar Teff", "unit": "K"},
    "koi_srad": {"label": "Stellar Radius", "unit": "R☉"},
}

EARTH_SIZE_MIN_RADE = 0.5
EARTH_SIZE_MAX_RADE = 1.8
