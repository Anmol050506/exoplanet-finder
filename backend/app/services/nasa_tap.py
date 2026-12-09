from __future__ import annotations

import json
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from typing import Any

import httpx
import pandas as pd

from app.config import (
    CACHE_META_PATH,
    DATA_CACHE_DIR,
    KOI_CACHE_PATH,
    KOI_COLUMNS,
    MODEL_FEATURES,
    NASA_TAP_URL,
    PSCOMPPARS_CACHE_PATH,
    PSCOMPPARS_COLUMNS,
    PSCOMPPARS_NUMERIC_COLS,
)


def build_pscomppars_adql() -> str:
    """Build ADQL query for NASA Exoplanet Archive pscomppars confirmed planets."""
    cols = ", ".join(PSCOMPPARS_COLUMNS)
    return f"SELECT {cols} FROM pscomppars"


def build_koi_adql() -> str:
    """Build ADQL query for NASA Kepler Objects of Interest cumulative table."""
    cols = ", ".join(KOI_COLUMNS)
    return (
        f"SELECT {cols} FROM cumulative "
        "WHERE koi_disposition IN ('CONFIRMED', 'FALSE POSITIVE', 'CANDIDATE')"
    )


def fetch_tap_csv(
    adql_query: str,
    client: httpx.Client | None = None,
    timeout: float = 90.0,
) -> str:
    """Execute a synchronous ADQL query against NASA Exoplanet Archive TAP API."""
    params = {"query": adql_query, "format": "csv"}
    headers = {"User-Agent": "ExoplanetFinder/1.0 (NASA TAP Research Client)"}

    if client is not None:
        response = client.get(NASA_TAP_URL, params=params, headers=headers, timeout=timeout)
        response.raise_for_status()
        text = response.text
    else:
        with httpx.Client(follow_redirects=True, timeout=timeout) as owned_client:
            response = owned_client.get(NASA_TAP_URL, params=params, headers=headers)
            response.raise_for_status()
            text = response.text

    stripped = text.lstrip()
    if not stripped:
        raise ValueError("NASA TAP API returned an empty response.")
    if stripped.startswith("<"):
        snippet = stripped[:300].replace("\n", " ")
        raise ValueError(f"NASA TAP API returned XML/HTML error instead of CSV: {snippet}")
    return text


def _atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(content, encoding="utf-8")
    tmp_path.replace(path)


def _validate_csv_columns(csv_text: str, expected_cols: list[str], table_name: str) -> int:
    df = pd.read_csv(StringIO(csv_text))
    missing = [col for col in expected_cols if col not in df.columns]
    if missing:
        raise ValueError(
            f"NASA TAP response for {table_name} missing expected columns: {missing}"
        )
    if df.empty:
        raise ValueError(f"NASA TAP response for {table_name} contained zero rows.")
    return int(len(df))


def read_cache_meta(meta_path: Path = CACHE_META_PATH) -> dict[str, Any]:
    """Read local cache metadata if present."""
    if not meta_path.exists():
        return {}
    try:
        return json.loads(meta_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def _csv_has_required_columns(path: Path, expected_cols: list[str]) -> bool:
    if not path.exists() or path.stat().st_size == 0:
        return False
    try:
        header_df = pd.read_csv(path, nrows=0)
        return all(col in header_df.columns for col in expected_cols)
    except Exception:
        return False


def ensure_data_cached(
    force_refresh: bool = False,
    client: httpx.Client | None = None,
    pscomppars_path: Path = PSCOMPPARS_CACHE_PATH,
    koi_path: Path = KOI_CACHE_PATH,
    meta_path: Path = CACHE_META_PATH,
) -> dict[str, Any]:
    """Ensure NASA pscomppars and KOI cumulative CSV datasets are cached locally."""
    DATA_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    has_ps = _csv_has_required_columns(pscomppars_path, PSCOMPPARS_COLUMNS)
    has_koi = _csv_has_required_columns(koi_path, KOI_COLUMNS)

    if not force_refresh and has_ps and has_koi:
        meta = read_cache_meta(meta_path)
        if not meta:
            meta = {
                "last_refreshed_utc": datetime.now(timezone.utc).isoformat(),
                "pscomppars_rows": int(len(load_planets_df(pscomppars_path))),
                "koi_rows": int(len(load_koi_df(koi_path))),
                "cache_source": "local_cache",
            }
            _atomic_write_text(meta_path, json.dumps(meta, indent=2))
        else:
            meta["cache_source"] = "local_cache"
        return meta

    ps_csv = fetch_tap_csv(build_pscomppars_adql(), client=client)
    ps_rows = _validate_csv_columns(ps_csv, PSCOMPPARS_COLUMNS, "pscomppars")

    koi_csv = fetch_tap_csv(build_koi_adql(), client=client)
    koi_rows = _validate_csv_columns(koi_csv, KOI_COLUMNS, "cumulative")

    _atomic_write_text(pscomppars_path, ps_csv)
    _atomic_write_text(koi_path, koi_csv)

    meta = {
        "last_refreshed_utc": datetime.now(timezone.utc).isoformat(),
        "pscomppars_rows": ps_rows,
        "koi_rows": koi_rows,
        "cache_source": "nasa_tap_live",
    }
    _atomic_write_text(meta_path, json.dumps(meta, indent=2))
    return meta


def load_planets_df(path: Path = PSCOMPPARS_CACHE_PATH) -> pd.DataFrame:
    """Load cached confirmed exoplanets CSV with clean numeric coercion."""
    if not path.exists():
        raise FileNotFoundError(f"Confirmed planets cache missing at {path}")
    df = pd.read_csv(path, low_memory=False)
    for col in PSCOMPPARS_COLUMNS:
        if col not in df.columns:
            df[col] = pd.NA
    for col in PSCOMPPARS_NUMERIC_COLS:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    for col in ("pl_name", "hostname", "discoverymethod"):
        df[col] = df[col].astype("string").str.strip()
    df = df.dropna(subset=["pl_name"]).drop_duplicates(subset=["pl_name"]).reset_index(drop=True)
    return df


def load_koi_df(path: Path = KOI_CACHE_PATH) -> pd.DataFrame:
    """Load cached NASA KOI cumulative CSV with clean numeric coercion."""
    if not path.exists():
        raise FileNotFoundError(f"KOI cumulative cache missing at {path}")
    df = pd.read_csv(path, low_memory=False)
    for col in KOI_COLUMNS:
        if col not in df.columns:
            df[col] = pd.NA
    if "kepid" in df.columns:
        df["kepid"] = pd.to_numeric(df["kepid"], errors="coerce")
    for col in MODEL_FEATURES:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    for col in ("kepoi_name", "kepler_name", "koi_disposition"):
        df[col] = df[col].astype("string").str.strip()
    df = df.dropna(subset=["kepoi_name"]).drop_duplicates(subset=["kepoi_name"]).reset_index(drop=True)
    return df
