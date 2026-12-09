from __future__ import annotations

import json
import logging
import math
import re
import time
from pathlib import Path
from typing import Any, Literal

import lightkurve as lk
import numpy as np
import pandas as pd

from app.config import LIGHTCURVE_CACHE_DIR
from app.utils import clean_float

MissionChoice = Literal["auto", "TESS", "Kepler"]

MAST_TIMEOUT_SECONDS = 75.0
FALLBACK_LIGHTCURVE_CACHE_DIR = Path("/tmp/exoplanet_lightcurves")

MAX_RAW_POINTS = 800
MAX_FOLDED_POINTS = 800
PHASE_BIN_COUNT = 120

logger = logging.getLogger("exoplanet_finder.lightcurve")

KOI_PATTERN = re.compile(r"^(?:K|KOI[- ]?)0*(\d+)(?:\.\d+)?$", re.IGNORECASE)
PLANET_LETTER_SUFFIX = re.compile(r"\s+[b-z]$", re.IGNORECASE)
KEPLER_TARGET_PATTERN = re.compile(r"^(?:KIC|KOI|KEPLER-|K\d{4,})", re.IGNORECASE)


def _safe_cache_key(target: str, mission: str, period: float | None) -> str:
    norm_target = re.sub(r"[^a-zA-Z0-9._-]+", "_", target.strip().upper()).strip("_")
    period_part = f"p{round(period, 5):.5f}" if period and period > 0 else "noperiod"
    return f"{norm_target}_{mission.lower()}_{period_part}.json"


def resolve_target_queries(
    target: str,
    koi_df: pd.DataFrame | None = None,
) -> tuple[list[str], bool]:
    """
    Resolve a planet/KOI/host identifier into ordered MAST query targets
    and whether the target is Kepler-native.
    """
    cleaned = target.strip()
    queries: list[str] = []

    def _add(item: str | None) -> None:
        if item:
            val = item.strip()
            if val and val not in queries:
                queries.append(val)

    koi_match = KOI_PATTERN.match(cleaned)
    if koi_match and koi_df is not None and not koi_df.empty:
        matched = koi_df[
            koi_df["kepoi_name"].fillna("").str.upper() == cleaned.upper()
        ]
        if not matched.empty:
            row = matched.iloc[0]
            kepler_name = row.get("kepler_name")
            if pd.notna(kepler_name) and str(kepler_name).strip():
                host = PLANET_LETTER_SUFFIX.sub("", str(kepler_name).strip())
                _add(host)
            kepid = row.get("kepid")
            if pd.notna(kepid):
                try:
                    _add(f"KIC {int(float(kepid))}")
                except (TypeError, ValueError):
                    pass

    if koi_match:
        koi_num = int(koi_match.group(1))
        _add(f"KOI-{koi_num}")

    # If caller passed a planet name like "Kepler-7 b", prefer its host star
    stripped_host = PLANET_LETTER_SUFFIX.sub("", cleaned)
    if stripped_host != cleaned:
        _add(stripped_host)
    _add(cleaned)

    is_kepler_native = any(KEPLER_TARGET_PATTERN.match(q) for q in queries)
    return queries, is_kepler_native


def _build_search_plan(
    mission: MissionChoice,
    is_kepler_native: bool,
) -> list[tuple[str, str | None, int | str | None]]:
    """Build ordered (mission, author, exptime) search attempts favoring lightweight cadences."""
    if mission == "Kepler":
        return [
            ("Kepler", "Kepler", "long"),
            ("Kepler", "Kepler", None),
            ("Kepler", None, "long"),
            ("Kepler", None, None),
        ]
    if mission == "TESS":
        return [
            ("TESS", "SPOC", 120),
            ("TESS", "SPOC", None),
            ("TESS", "QLP", None),
            ("TESS", None, None),
        ]
    if is_kepler_native:
        return [
            ("Kepler", "Kepler", "long"),
            ("TESS", "SPOC", 120),
            ("TESS", "QLP", None),
            ("Kepler", "Kepler", None),
            ("Kepler", None, None),
        ]
    return [
        ("TESS", "SPOC", 120),
        ("TESS", "SPOC", None),
        ("TESS", "QLP", None),
        ("Kepler", "Kepler", "long"),
        ("TESS", None, None),
    ]


def _resolve_writable_cache_dir(
    preferred_dir: Path,
    fallback_dir: Path = FALLBACK_LIGHTCURVE_CACHE_DIR,
) -> Path:
    """Return a writable cache directory (with _fits subdir), falling back to /tmp."""
    for candidate in (preferred_dir, fallback_dir):
        try:
            candidate.mkdir(parents=True, exist_ok=True)
            (candidate / "_fits").mkdir(parents=True, exist_ok=True)
            probe = candidate / ".write_probe"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink(missing_ok=True)
            return candidate
        except OSError as exc:
            logger.warning("Cache directory %s not writable (%s); trying fallback.", candidate, exc)
    return preferred_dir


def _to_float_array(arr: Any) -> np.ndarray:
    raw = getattr(arr, "value", arr)
    if np.ma.isMaskedArray(raw):
        return np.asarray(raw.filled(np.nan), dtype=float)
    return np.asarray(raw, dtype=float)


def _format_cadence(lc: Any, time_arr: np.ndarray) -> str | None:
    meta = getattr(lc, "meta", {}) or {}
    exptime = meta.get("EXPTIME") or meta.get("TIMEDEL")
    seconds: float | None = None
    if exptime is not None:
        try:
            val = float(exptime)
            if math.isfinite(val) and val > 0:
                seconds = val * 86400.0 if val < 1.0 and "TIMEDEL" in meta else val
        except (TypeError, ValueError):
            seconds = None

    if seconds is None and len(time_arr) >= 2:
        diffs = np.diff(np.sort(time_arr))
        pos = diffs[diffs > 0]
        if len(pos) > 0:
            seconds = float(np.median(pos) * 86400.0)

    if seconds is None or not math.isfinite(seconds):
        return None
    if seconds >= 120.0:
        return f"{round(seconds / 60.0):.0f}m"
    return f"{round(seconds):.0f}s"


def _downsample_raw_series(
    time_arr: np.ndarray,
    flux_arr: np.ndarray,
    err_arr: np.ndarray | None,
    max_points: int = MAX_RAW_POINTS,
) -> list[dict[str, float | None]]:
    n = len(time_arr)
    if n == 0:
        return []
    if n <= max_points:
        points: list[dict[str, float | None]] = []
        for idx in range(n):
            x = clean_float(time_arr[idx])
            y = clean_float(flux_arr[idx])
            e = clean_float(err_arr[idx]) if err_arr is not None else None
            if x is not None and y is not None:
                points.append(
                    {
                        "x": round(x, 5),
                        "flux": round(y, 6),
                        "flux_err": round(e, 6) if e is not None else None,
                    }
                )
        return points

    edges = np.linspace(time_arr[0], time_arr[-1], max_points + 1)
    bin_ids = np.clip(np.digitize(time_arr, edges) - 1, 0, max_points - 1)
    points = []
    for b in range(max_points):
        mask = bin_ids == b
        if not np.any(mask):
            continue
        x = clean_float(np.mean(time_arr[mask]))
        y = clean_float(np.mean(flux_arr[mask]))
        e = (
            clean_float(np.mean(err_arr[mask]) / math.sqrt(int(np.sum(mask))))
            if err_arr is not None and np.any(np.isfinite(err_arr[mask]))
            else None
        )
        if x is not None and y is not None:
            points.append(
                {
                    "x": round(x, 5),
                    "flux": round(y, 6),
                    "flux_err": round(e, 6) if e is not None else None,
                }
            )
    return points


def _estimate_transit_epoch(
    time_arr: np.ndarray,
    flux_arr: np.ndarray,
    period: float,
) -> float:
    """Locate the primary transit center so phase=0 aligns with the deepest flux dip."""
    t_ref = float(time_arr[0])
    n_bins = 200
    phase_01 = ((time_arr - t_ref) % period) / period
    bin_idx = np.clip((phase_01 * n_bins).astype(int), 0, n_bins - 1)

    bin_med = np.ones(n_bins, dtype=float)
    valid = np.zeros(n_bins, dtype=bool)
    for b in range(n_bins):
        mask = bin_idx == b
        if np.any(mask):
            bin_med[b] = float(np.median(flux_arr[mask]))
            valid[b] = True

    if not np.any(valid):
        return t_ref

    fill_val = float(np.median(bin_med[valid]))
    bin_med[~valid] = fill_val
    # Circular 3-bin moving average suppresses single-point spikes
    smoothed = (np.roll(bin_med, -1) + bin_med + np.roll(bin_med, 1)) / 3.0
    best_bin = int(np.argmin(smoothed))
    return float(t_ref + ((best_bin + 0.5) / n_bins) * period)


def _compute_phase_folded(
    lc_clean: Any,
    time_arr: np.ndarray,
    flux_arr: np.ndarray,
    period: float,
) -> tuple[list[dict[str, float | None]], list[dict[str, float]], float | None]:
    """Flatten stellar variability, fold on orbital period, and bin the transit curve."""
    flat_lc = lc_clean
    n = len(time_arr)
    if n >= 25:
        diffs = np.diff(time_arr)
        pos_diffs = diffs[diffs > 0]
        dt = float(np.median(pos_diffs)) if len(pos_diffs) > 0 else 0.02
        win = int(round(1.5 / max(dt, 1e-4))) | 1
        max_odd = n - 1 if n % 2 == 0 else n - 2
        win = min(401, max_odd, max(11, win))
        if win >= 11 and win < n:
            try:
                flat_lc = lc_clean.flatten(window_length=win).remove_nans()
            except Exception:
                flat_lc = lc_clean

    flat_t = _to_float_array(flat_lc.time)
    flat_f = _to_float_array(flat_lc.flux)
    finite_mask = np.isfinite(flat_t) & np.isfinite(flat_f)
    flat_t = flat_t[finite_mask]
    flat_f = flat_f[finite_mask]

    if len(flat_t) < 5:
        return [], [], None

    epoch_time = _estimate_transit_epoch(flat_t, flat_f, period)
    folded = flat_lc.fold(period=period, epoch_time=epoch_time, normalize_phase=True)

    phase_arr = _to_float_array(folded.phase)
    folded_flux = _to_float_array(folded.flux)
    valid = np.isfinite(phase_arr) & np.isfinite(folded_flux)
    phase_arr = phase_arr[valid]
    folded_flux = folded_flux[valid]

    order = np.argsort(phase_arr)
    phase_arr = phase_arr[order]
    folded_flux = folded_flux[order]

    # Retain higher point density inside the transit window (|phase| <= 0.1)
    core_mask = np.abs(phase_arr) <= 0.1
    outer_mask = ~core_mask

    def _subsample(p: np.ndarray, f: np.ndarray, limit: int) -> list[tuple[float, float]]:
        if len(p) == 0:
            return []
        if len(p) <= limit:
            return list(zip(p.tolist(), f.tolist()))
        idx = np.linspace(0, len(p) - 1, limit, dtype=int)
        return list(zip(p[idx].tolist(), f[idx].tolist()))

    core_pts = _subsample(phase_arr[core_mask], folded_flux[core_mask], MAX_FOLDED_POINTS // 2)
    outer_pts = _subsample(
        phase_arr[outer_mask],
        folded_flux[outer_mask],
        MAX_FOLDED_POINTS - len(core_pts),
    )
    combined = sorted(core_pts + outer_pts, key=lambda pair: pair[0])

    phase_folded = []
    for p_val, f_val in combined:
        p_clean = clean_float(p_val)
        f_clean = clean_float(f_val)
        if p_clean is not None and f_clean is not None:
            phase_folded.append(
                {
                    "x": round(p_clean, 5),
                    "flux": round(f_clean, 6),
                    "flux_err": None,
                }
            )

    edges = np.linspace(-0.5, 0.5, PHASE_BIN_COUNT + 1)
    bin_ids = np.clip(np.digitize(phase_arr, edges) - 1, 0, PHASE_BIN_COUNT - 1)
    phase_binned: list[dict[str, float]] = []
    for b in range(PHASE_BIN_COUNT):
        mask = bin_ids == b
        if not np.any(mask):
            continue
        p_mean = clean_float(np.mean(phase_arr[mask]))
        f_med = clean_float(np.median(folded_flux[mask]))
        if p_mean is not None and f_med is not None:
            phase_binned.append(
                {
                    "phase": round(p_mean, 5),
                    "flux": round(f_med, 6),
                }
            )

    return phase_folded, phase_binned, clean_float(epoch_time)


def _download_single_lightcurve(
    queries: list[str],
    search_plan: list[tuple[str, str | None, int | str | None]],
    fits_dir: Path,
    ra: float | None = None,
    dec: float | None = None,
) -> tuple[Any | None, str, str, str | None]:
    fits_dir.mkdir(parents=True, exist_ok=True)

    search_targets: list[tuple[str, int | None, str]] = []
    if ra is not None and dec is not None and 0.0 <= ra <= 360.0 and -90.0 <= dec <= 90.0:
        search_targets.append((f"{ra:.6f} {dec:.6f}", 10, queries[0]))
    for query_target in queries:
        search_targets.append((query_target, None, query_target))

    total_search_s = 0.0
    for search_target, search_radius, display_target in search_targets:
        for mission_name, author_name, exptime in search_plan:
            kwargs: dict[str, Any] = {"mission": mission_name}
            if author_name is not None:
                kwargs["author"] = author_name
            if exptime is not None:
                kwargs["exptime"] = exptime
            if search_radius is not None:
                kwargs["radius"] = search_radius

            t_search = time.perf_counter()
            try:
                sr = lk.search_lightcurve(search_target, **kwargs)
            except Exception as exc:
                total_search_s += time.perf_counter() - t_search
                logger.debug(
                    "MAST search failed for target=%r (%s): %s",
                    search_target,
                    kwargs,
                    exc,
                )
                continue
            step_search_s = time.perf_counter() - t_search
            total_search_s += step_search_s

            if sr is None or len(sr) == 0:
                continue

            for idx in range(min(2, len(sr))):
                t_dl = time.perf_counter()
                try:
                    lc = sr[idx].download(download_dir=str(fits_dir))
                except Exception as exc:
                    logger.warning(
                        "MAST download attempt %d failed for %r (%s): %s",
                        idx,
                        search_target,
                        kwargs,
                        exc,
                    )
                    continue
                dl_s = time.perf_counter() - t_dl
                if lc is not None and len(lc) > 5:
                    logger.info(
                        "MAST light curve retrieved: target=%s query=%r mission=%s author=%s exptime=%s search=%.2fs download=%.2fs",
                        display_target,
                        search_target,
                        mission_name,
                        author_name,
                        exptime,
                        total_search_s,
                        dl_s,
                    )
                    return lc, display_target, mission_name, author_name
    logger.info(
        "No MAST light curve found for target=%s after %.2fs search.",
        queries[0],
        total_search_s,
    )
    return None, queries[-1], "Unknown", None


def get_lightcurve(
    target: str,
    period: float | None = None,
    mission: MissionChoice = "auto",
    koi_df: pd.DataFrame | None = None,
    cache_dir: Path | None = None,
    ra: float | None = None,
    dec: float | None = None,
) -> dict[str, Any]:
    """Fetch, clean, optionally phase-fold, and locally cache a NASA MAST light curve."""
    t_start = time.perf_counter()
    clean_period = clean_float(period)
    if clean_period is not None and clean_period <= 0:
        clean_period = None
    clean_ra = clean_float(ra)
    clean_dec = clean_float(dec)

    queries, is_kepler_native = resolve_target_queries(target, koi_df=koi_df)
    effective_cache_dir = _resolve_writable_cache_dir(
        cache_dir if cache_dir is not None else LIGHTCURVE_CACHE_DIR
    )
    cache_path = effective_cache_dir / _safe_cache_key(queries[0], mission, clean_period)

    if cache_path.exists() and cache_path.stat().st_size > 0:
        try:
            cached_payload = json.loads(cache_path.read_text(encoding="utf-8"))
            cached_meta = cached_payload.get("metadata") or {}
            needs_coverage_field = (
                bool(cached_payload.get("available"))
                and clean_period is not None
                and "phase_coverage_ratio" not in cached_meta
            )
            if not needs_coverage_field:
                cached_payload["cached"] = True
                logger.info(
                    "Served cached light curve for %s in %.3fs.",
                    queries[0],
                    time.perf_counter() - t_start,
                )
                return cached_payload
        except (OSError, json.JSONDecodeError):
            pass

    search_plan = _build_search_plan(mission, is_kepler_native)
    fits_dir = effective_cache_dir / "_fits"
    lc, resolved_target, fallback_mission, fallback_author = _download_single_lightcurve(
        queries,
        search_plan,
        fits_dir,
        ra=clean_ra,
        dec=clean_dec,
    )

    if lc is None:
        payload: dict[str, Any] = {
            "available": False,
            "requested_target": target,
            "target": queries[0],
            "period": clean_period,
            "cached": False,
            "message": "No TESS or Kepler light curve found in MAST for this target.",
            "metadata": None,
            "raw_series": [],
            "phase_folded": [],
            "phase_binned": [],
        }
        _atomic_write_json(cache_path, payload)
        return payload

    t_process = time.perf_counter()
    lc_clean = lc.remove_nans().normalize()
    time_arr = _to_float_array(lc_clean.time)
    flux_arr = _to_float_array(lc_clean.flux)
    err_arr = (
        _to_float_array(lc_clean.flux_err)
        if getattr(lc_clean, "flux_err", None) is not None
        else None
    )

    finite = np.isfinite(time_arr) & np.isfinite(flux_arr)
    time_arr = time_arr[finite]
    flux_arr = flux_arr[finite]
    if err_arr is not None:
        err_arr = err_arr[finite]

    if len(time_arr) == 0:
        payload = {
            "available": False,
            "requested_target": target,
            "target": resolved_target,
            "period": clean_period,
            "cached": False,
            "message": "No TESS or Kepler light curve found in MAST for this target.",
            "metadata": None,
            "raw_series": [],
            "phase_folded": [],
            "phase_binned": [],
        }
        _atomic_write_json(cache_path, payload)
        return payload

    order = np.argsort(time_arr)
    time_arr = time_arr[order]
    flux_arr = flux_arr[order]
    if err_arr is not None:
        err_arr = err_arr[order]

    # Remove >5-sigma upward cosmic-ray/flare spikes while preserving planetary transits
    med = float(np.median(flux_arr))
    mad = float(np.median(np.abs(flux_arr - med)))
    sigma = 1.4826 * mad if mad > 0 else float(np.std(flux_arr))
    keep = flux_arr > 0.0
    if sigma > 0 and math.isfinite(sigma):
        keep = keep & (flux_arr <= med + 5.0 * sigma)

    if int(np.sum(keep)) >= 5:
        lc_clean = lc_clean[order][keep]
        time_arr = time_arr[keep]
        flux_arr = flux_arr[keep]
        if err_arr is not None:
            err_arr = err_arr[keep]

    raw_series = _downsample_raw_series(time_arr, flux_arr, err_arr)

    phase_folded: list[dict[str, float | None]] = []
    phase_binned: list[dict[str, float]] = []
    transit_epoch: float | None = None
    phase_coverage_ratio: float | None = None
    if clean_period is not None:
        if len(time_arr) >= 2:
            time_span_days = max(0.0, float(time_arr[-1] - time_arr[0]))
            phase_coverage_ratio = round(min(1.0, time_span_days / clean_period), 4)
        phase_folded, phase_binned, transit_epoch = _compute_phase_folded(
            lc_clean, time_arr, flux_arr, clean_period
        )

    meta = getattr(lc_clean, "meta", {}) or {}
    mission_val = str(
        getattr(lc_clean, "mission", None)
        or meta.get("MISSION")
        or meta.get("TELESCOP")
        or fallback_mission
    ).strip()
    author_val = (
        str(
            getattr(lc_clean, "author", None)
            or meta.get("AUTHOR")
            or fallback_author
            or ""
        ).strip()
        or None
    )

    sector = getattr(lc_clean, "sector", None) or meta.get("SECTOR")
    quarter = getattr(lc_clean, "quarter", None) or meta.get("QUARTER")
    campaign = getattr(lc_clean, "campaign", None) or meta.get("CAMPAIGN")
    sector_or_quarter: str | None = None
    if sector is not None:
        sector_or_quarter = f"Sector {int(sector)}"
    elif quarter is not None:
        sector_or_quarter = f"Quarter {int(quarter)}"
    elif campaign is not None:
        sector_or_quarter = f"Campaign {int(campaign)}"

    upper_mission = mission_val.upper()
    time_unit = (
        "BTJD (days)"
        if "TESS" in upper_mission
        else "BKJD (days)"
        if ("KEPLER" in upper_mission or "K2" in upper_mission)
        else "Time (days)"
    )

    payload = {
        "available": True,
        "requested_target": target,
        "target": resolved_target,
        "period": clean_period,
        "cached": False,
        "message": None,
        "metadata": {
            "mission": mission_val,
            "author": author_val,
            "sector_or_quarter": sector_or_quarter,
            "cadence": _format_cadence(lc_clean, time_arr),
            "time_unit": time_unit,
            "raw_point_count": int(len(time_arr)),
            "transit_epoch": round(transit_epoch, 5) if transit_epoch is not None else None,
            "phase_coverage_ratio": phase_coverage_ratio,
        },
        "raw_series": raw_series,
        "phase_folded": phase_folded,
        "phase_binned": phase_binned,
    }
    _atomic_write_json(cache_path, payload)
    logger.info(
        "Processed light curve for %s (%d pts) in %.2fs (total %.2fs).",
        resolved_target,
        len(time_arr),
        time.perf_counter() - t_process,
        time.perf_counter() - t_start,
    )
    return payload


def _atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(data), encoding="utf-8")
    tmp_path.replace(path)
