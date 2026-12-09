from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from app.config import EARTH_SIZE_MAX_RADE, EARTH_SIZE_MIN_RADE
from app.utils import clean_float, clean_int, sanitize_dataframe_records

PLANET_INT_COLS = {"disc_year"}
PLANET_STR_COLS = {"pl_name", "hostname", "discoverymethod"}
PLANET_BOOL_COLS = {"in_habitable_zone", "is_earth_sized"}

PLOT_COLUMNS = [
    "pl_name",
    "hostname",
    "discoverymethod",
    "disc_year",
    "pl_orbper",
    "pl_rade",
    "pl_eqt",
    "pl_insol",
    "sy_dist",
    "st_teff",
    "in_habitable_zone",
    "is_earth_sized",
]

SORTABLE_COLUMNS = {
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
}


def kopparapu_hz_flux_bounds(st_teff: float | None) -> tuple[float, float]:
    """
    Compute optimistic Habitable Zone stellar insolation flux bounds (Early Mars to Recent Venus)
    in Earth flux units using Kopparapu et al. (2013/2014) polynomial coefficients.
    """
    if st_teff is None or not math.isfinite(st_teff) or st_teff < 2600.0 or st_teff > 7200.0:
        return (0.32, 1.78)

    t_star = st_teff - 5780.0
    s_inner = (
        1.776
        + 2.136e-4 * t_star
        + 2.533e-8 * (t_star**2)
        - 1.332e-11 * (t_star**3)
        - 3.097e-15 * (t_star**4)
    )
    s_outer = (
        0.320
        + 5.547e-5 * t_star
        + 1.526e-9 * (t_star**2)
        - 2.874e-12 * (t_star**3)
        - 5.011e-16 * (t_star**4)
    )
    return (max(0.1, s_outer), max(s_outer + 0.1, s_inner))


def is_in_habitable_zone(
    pl_insol: float | None,
    pl_eqt: float | None,
    st_teff: float | None,
) -> bool:
    """Estimate whether a planet lies within the optimistic Habitable Zone."""
    if pl_insol is not None and math.isfinite(pl_insol) and pl_insol > 0:
        s_outer, s_inner = kopparapu_hz_flux_bounds(st_teff)
        return s_outer <= pl_insol <= s_inner
    if pl_eqt is not None and math.isfinite(pl_eqt) and pl_eqt > 0:
        return 180.0 <= pl_eqt <= 310.0
    return False


def enrich_planets_df(df: pd.DataFrame) -> pd.DataFrame:
    """Attach estimated Habitable Zone and Earth-size boolean flags to planets DataFrame."""
    enriched = df.copy()

    hz_flags = [
        is_in_habitable_zone(clean_float(insol), clean_float(eqt), clean_float(teff))
        for insol, eqt, teff in zip(
            enriched["pl_insol"], enriched["pl_eqt"], enriched["st_teff"]
        )
    ]
    enriched["in_habitable_zone"] = pd.Series(hz_flags, index=enriched.index, dtype=bool)

    rade = pd.to_numeric(enriched["pl_rade"], errors="coerce")
    enriched["is_earth_sized"] = (
        rade.notna() & (rade >= EARTH_SIZE_MIN_RADE) & (rade <= EARTH_SIZE_MAX_RADE)
    )
    return enriched


def _apply_range_filter(
    mask: pd.Series,
    series: pd.Series,
    min_val: float | None,
    max_val: float | None,
) -> pd.Series:
    if min_val is not None:
        mask = mask & series.notna() & (series >= min_val)
    if max_val is not None:
        mask = mask & series.notna() & (series <= max_val)
    return mask


def query_planets(
    df: pd.DataFrame,
    *,
    search: str | None = None,
    discoverymethod: str | None = None,
    min_radius: float | None = None,
    max_radius: float | None = None,
    min_period: float | None = None,
    max_period: float | None = None,
    min_teff: float | None = None,
    max_teff: float | None = None,
    min_dist: float | None = None,
    max_dist: float | None = None,
    habitable_only: bool = False,
    sort_by: str = "pl_name",
    sort_order: str = "asc",
    page: int = 1,
    page_size: int = 50,
) -> dict[str, Any]:
    """Filter, aggregate telemetry stats, prepare scatter points, and paginate planets."""
    if "in_habitable_zone" not in df.columns or "is_earth_sized" not in df.columns:
        df = enrich_planets_df(df)

    mask = pd.Series(True, index=df.index, dtype=bool)

    if search and search.strip():
        needle = search.strip()
        name_match = df["pl_name"].fillna("").str.contains(needle, case=False, regex=False)
        host_match = df["hostname"].fillna("").str.contains(needle, case=False, regex=False)
        mask = mask & (name_match | host_match)

    if discoverymethod and discoverymethod.strip().upper() != "ALL":
        method = discoverymethod.strip()
        mask = mask & (df["discoverymethod"].fillna("") == method)

    mask = _apply_range_filter(mask, df["pl_rade"], min_radius, max_radius)
    mask = _apply_range_filter(mask, df["pl_orbper"], min_period, max_period)
    mask = _apply_range_filter(mask, df["st_teff"], min_teff, max_teff)
    mask = _apply_range_filter(mask, df["sy_dist"], min_dist, max_dist)

    if habitable_only:
        mask = mask & df["in_habitable_zone"]

    filtered = df.loc[mask].copy()

    sort_col = sort_by if sort_by in SORTABLE_COLUMNS else "pl_name"
    ascending = sort_order.lower() != "desc"
    filtered = filtered.sort_values(
        by=sort_col,
        ascending=ascending,
        na_position="last",
        kind="mergesort",
    )

    total_count = int(len(filtered))
    habitable_count = int(filtered["in_habitable_zone"].sum()) if total_count else 0
    earth_sized_hz_count = (
        int((filtered["in_habitable_zone"] & filtered["is_earth_sized"]).sum())
        if total_count
        else 0
    )

    method_counts = (
        df["discoverymethod"]
        .dropna()
        .value_counts()
        .items()
    )
    discovery_methods = [
        {"method": str(method), "count": int(cnt)} for method, cnt in method_counts
    ]

    valid_years = filtered["disc_year"].dropna()
    stats = {
        "total_count": total_count,
        "habitable_count": habitable_count,
        "earth_sized_hz_count": earth_sized_hz_count,
        "median_radius": clean_float(filtered["pl_rade"].median()) if total_count else None,
        "median_period": clean_float(filtered["pl_orbper"].median()) if total_count else None,
        "median_distance": clean_float(filtered["sy_dist"].median()) if total_count else None,
        "min_disc_year": clean_int(valid_years.min()) if not valid_years.empty else None,
        "max_disc_year": clean_int(valid_years.max()) if not valid_years.empty else None,
        "discovery_methods": discovery_methods,
    }

    plot_mask = (
        filtered["pl_orbper"].notna()
        & (filtered["pl_orbper"] > 0)
        & filtered["pl_rade"].notna()
        & (filtered["pl_rade"] > 0)
        & np.isfinite(filtered["pl_orbper"])
        & np.isfinite(filtered["pl_rade"])
    )
    plot_df = filtered.loc[plot_mask, PLOT_COLUMNS]
    plot_points = sanitize_dataframe_records(
        plot_df,
        int_cols=PLANET_INT_COLS,
        str_cols=PLANET_STR_COLS,
        bool_cols=PLANET_BOOL_COLS,
    )

    safe_page_size = max(1, min(page_size, 500))
    total_pages = max(1, math.ceil(total_count / safe_page_size)) if total_count else 1
    safe_page = max(1, min(page, total_pages))
    start = (safe_page - 1) * safe_page_size
    end = start + safe_page_size
    page_df = filtered.iloc[start:end]

    items = sanitize_dataframe_records(
        page_df,
        int_cols=PLANET_INT_COLS,
        str_cols=PLANET_STR_COLS,
        bool_cols=PLANET_BOOL_COLS,
    )

    return {
        "page": safe_page,
        "page_size": safe_page_size,
        "total_pages": total_pages,
        "stats": stats,
        "items": items,
        "plot_points": plot_points,
    }
