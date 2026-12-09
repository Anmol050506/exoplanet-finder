from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from app.main import create_app
from app.services import lightcurve as lc_service


class _FakeArrayWrapper:
    def __init__(self, arr: np.ndarray) -> None:
        self.value = arr


class _FakeLightCurve:
    """Minimal mock mimicking Lightkurve's LightCurve / FoldedLightCurve API."""

    def __init__(
        self,
        time: np.ndarray,
        flux: np.ndarray,
        flux_err: np.ndarray | None = None,
        phase: np.ndarray | None = None,
        mission: str = "TESS",
        author: str = "SPOC",
        sector: int | None = 14,
        quarter: int | None = None,
    ) -> None:
        self.time = _FakeArrayWrapper(np.asarray(time, dtype=float))
        self.flux = _FakeArrayWrapper(np.asarray(flux, dtype=float))
        self.flux_err = (
            _FakeArrayWrapper(np.asarray(flux_err, dtype=float))
            if flux_err is not None
            else None
        )
        self.phase = (
            _FakeArrayWrapper(np.asarray(phase, dtype=float))
            if phase is not None
            else None
        )
        self.mission = mission
        self.author = author
        self.sector = sector
        self.quarter = quarter
        self.campaign = None
        self.meta = {
            "MISSION": mission,
            "AUTHOR": author,
            "EXPTIME": 120.0,
        }
        if sector is not None:
            self.meta["SECTOR"] = sector
        if quarter is not None:
            self.meta["QUARTER"] = quarter

    def __len__(self) -> int:
        return len(self.time.value)

    def __getitem__(self, mask):
        return _FakeLightCurve(
            self.time.value[mask],
            self.flux.value[mask],
            self.flux_err.value[mask] if self.flux_err is not None else None,
            self.phase.value[mask] if self.phase is not None else None,
            mission=self.mission,
            author=self.author,
            sector=self.sector,
            quarter=self.quarter,
        )

    def remove_nans(self) -> _FakeLightCurve:
        mask = np.isfinite(self.time.value) & np.isfinite(self.flux.value)
        return self[mask]

    def normalize(self) -> _FakeLightCurve:
        med = float(np.nanmedian(self.flux.value))
        if not np.isfinite(med) or med == 0:
            med = 1.0
        err = self.flux_err.value / med if self.flux_err is not None else None
        return _FakeLightCurve(
            self.time.value,
            self.flux.value / med,
            err,
            self.phase.value if self.phase is not None else None,
            mission=self.mission,
            author=self.author,
            sector=self.sector,
            quarter=self.quarter,
        )

    def flatten(self, window_length: int = 101) -> _FakeLightCurve:
        # Preserve transit dip while normalizing baseline
        _ = window_length
        return self.normalize()

    def fold(
        self,
        period: float,
        epoch_time: float = 0.0,
        normalize_phase: bool = True,
    ) -> _FakeLightCurve:
        phase = ((self.time.value - epoch_time + 0.5 * period) % period) / period - 0.5
        if not normalize_phase:
            phase = phase * period
        return _FakeLightCurve(
            self.time.value,
            self.flux.value,
            self.flux_err.value if self.flux_err is not None else None,
            phase=phase,
            mission=self.mission,
            author=self.author,
            sector=self.sector,
            quarter=self.quarter,
        )


class _FakeSearchResult:
    def __init__(self, lc: _FakeLightCurve | None) -> None:
        self._lc = lc

    def __len__(self) -> int:
        return 1 if self._lc is not None else 0

    def __getitem__(self, idx: int) -> SimpleNamespace:
        _ = idx
        return SimpleNamespace(download=lambda **_kwargs: self._lc)


def _make_synthetic_transit_lc() -> _FakeLightCurve:
    rng = np.random.default_rng(42)
    t = np.linspace(1680.0, 1707.0, 1600)
    period = 3.5
    epoch = 1681.2
    flux = 1000.0 + rng.normal(0.0, 0.3, size=len(t))
    phase = np.abs(((t - epoch + 0.5 * period) % period) / period - 0.5)
    # Inject 1.5% planetary transit dip around phase=0
    flux[phase < 0.025] -= 15.0
    # Inject NaNs and extreme upward cosmic-ray flare > 5 sigma
    flux[10] = np.nan
    flux[50] = 5000.0
    flux_err = np.full(len(t), 0.3)
    return _FakeLightCurve(t, flux, flux_err, mission="TESS", author="SPOC", sector=14)


def test_get_lightcurve_processing_phase_fold_and_cache(
    tmp_path: Path,
    monkeypatch,
) -> None:
    fake_lc = _make_synthetic_transit_lc()
    calls: list[tuple[str, dict]] = []

    def fake_search(target: str, **kwargs):
        calls.append((target, kwargs))
        return _FakeSearchResult(fake_lc)

    monkeypatch.setattr(lc_service.lk, "search_lightcurve", fake_search)

    res = lc_service.get_lightcurve(
        target="HAT-P-7",
        period=3.5,
        mission="auto",
        cache_dir=tmp_path,
    )

    assert len(calls) == 1
    assert calls[0][1] == {"mission": "TESS", "author": "SPOC", "exptime": 120}
    assert res["available"] is True
    assert res["cached"] is False
    assert res["metadata"]["mission"] == "TESS"
    assert res["metadata"]["author"] == "SPOC"
    assert res["metadata"]["sector_or_quarter"] == "Sector 14"
    assert res["metadata"]["phase_coverage_ratio"] == 1.0
    assert 0 < len(res["raw_series"]) <= lc_service.MAX_RAW_POINTS
    assert 0 < len(res["phase_folded"]) <= lc_service.MAX_FOLDED_POINTS
    assert len(res["phase_binned"]) > 10

    # Ensure >5-sigma upward spike (5000 / 1000 = 5.0) was clipped while transit dip (<0.99) remained
    raw_fluxes = [pt["flux"] for pt in res["raw_series"]]
    assert max(raw_fluxes) < 1.05
    assert min(pt["flux"] for pt in res["phase_binned"]) < 0.99

    # Ensure JSON serialization contains zero NaN/Inf
    dumped = json.dumps(res, allow_nan=False)
    assert "NaN" not in dumped

    # Second call uses cached JSON without calling lightkurve again
    cached_res = lc_service.get_lightcurve(
        target="HAT-P-7",
        period=3.5,
        mission="auto",
        cache_dir=tmp_path,
    )
    assert len(calls) == 1
    assert cached_res["cached"] is True
    assert cached_res["available"] is True


def test_get_lightcurve_unavailable_fallback_and_koi_resolution(
    tmp_path: Path,
    monkeypatch,
) -> None:
    queried_targets: list[str] = []

    def empty_search(target: str, **_kwargs):
        queried_targets.append(target)
        return _FakeSearchResult(None)

    monkeypatch.setattr(lc_service.lk, "search_lightcurve", empty_search)

    koi_df = pd.DataFrame(
        [
            {
                "kepoi_name": "K00755.01",
                "kepid": 10848459,
                "kepler_name": None,
            }
        ]
    )

    res = lc_service.get_lightcurve(
        target="K00755.01",
        period=2.525,
        mission="auto",
        koi_df=koi_df,
        cache_dir=tmp_path,
    )

    assert res["available"] is False
    assert "No TESS or Kepler light curve found in MAST" in res["message"]
    assert "KIC 10848459" in queried_targets


def test_lightcurve_api_endpoint(tmp_path: Path, monkeypatch) -> None:
    fake_lc = _make_synthetic_transit_lc()
    monkeypatch.setattr(
        lc_service.lk,
        "search_lightcurve",
        lambda *_args, **_kwargs: _FakeSearchResult(fake_lc),
    )
    monkeypatch.setattr(lc_service, "LIGHTCURVE_CACHE_DIR", tmp_path)

    app = create_app()
    app.state.koi_df = None
    client = TestClient(app, raise_server_exceptions=True)

    resp = client.get(
        "/api/lightcurve",
        params={
            "target": "HAT-P-7",
            "period": 3.5,
            "mission": "TESS",
            "ra": 292.247,
            "dec": 47.9695,
        },
    )
    assert resp.status_code == 200
    assert "NaN" not in resp.text
    body = resp.json()
    assert body["available"] is True
    assert body["metadata"]["phase_coverage_ratio"] == 1.0
    assert len(body["phase_binned"]) > 10
    assert lc_service.MAST_TIMEOUT_SECONDS == 75.0


def test_get_lightcurve_partial_orbit_coverage(
    tmp_path: Path,
    monkeypatch,
) -> None:
    fake_lc = _make_synthetic_transit_lc()
    monkeypatch.setattr(
        lc_service.lk,
        "search_lightcurve",
        lambda *_args, **_kwargs: _FakeSearchResult(fake_lc),
    )

    # 27-day TESS sector observing a 323-day orbit planet (~8.36% phase coverage)
    res = lc_service.get_lightcurve(
        target="Kepler-452",
        period=323.0,
        mission="TESS",
        cache_dir=tmp_path,
    )
    assert res["available"] is True
    ratio = res["metadata"]["phase_coverage_ratio"]
    assert ratio is not None
    assert 0.08 < ratio < 0.09
    assert ratio < 0.35


def test_kepler_prefers_long_cadence_and_coordinate_lookup(
    tmp_path: Path,
    monkeypatch,
) -> None:
    fake_lc = _make_synthetic_transit_lc()
    fake_lc.mission = "Kepler"
    fake_lc.author = "Kepler"
    fake_lc.sector = None
    fake_lc.quarter = 4
    calls: list[tuple[str, dict]] = []

    def fake_search(target: str, **kwargs):
        calls.append((target, kwargs))
        return _FakeSearchResult(fake_lc)

    monkeypatch.setattr(lc_service.lk, "search_lightcurve", fake_search)

    res = lc_service.get_lightcurve(
        target="Kepler-7 b",
        period=4.885,
        mission="auto",
        ra=288.5815,
        dec=41.0898,
        cache_dir=tmp_path,
    )
    assert res["available"] is True
    assert res["target"] == "Kepler-7"
    assert len(calls) == 1
    assert calls[0][0] == "288.581500 41.089800"
    assert calls[0][1] == {
        "mission": "Kepler",
        "author": "Kepler",
        "exptime": "long",
        "radius": 10,
    }


def test_coordinate_lookup_falls_back_to_target_name(
    tmp_path: Path,
    monkeypatch,
) -> None:
    fake_lc = _make_synthetic_transit_lc()
    queried: list[tuple[str, dict]] = []

    def fake_search(target: str, **kwargs):
        queried.append((target, kwargs))
        if "radius" in kwargs:
            return _FakeSearchResult(None)
        return _FakeSearchResult(fake_lc)

    monkeypatch.setattr(lc_service.lk, "search_lightcurve", fake_search)

    res = lc_service.get_lightcurve(
        target="Kepler-7",
        period=4.885,
        mission="Kepler",
        ra=288.5815,
        dec=41.0898,
        cache_dir=tmp_path,
    )
    assert res["available"] is True
    assert any("radius" in kw for _, kw in queried)
    assert queried[-1][0] == "Kepler-7"
    assert queried[-1][1] == {
        "mission": "Kepler",
        "author": "Kepler",
        "exptime": "long",
    }


def test_writable_cache_dir_fallback(tmp_path: Path, monkeypatch) -> None:
    unwritable = tmp_path / "blocked"
    fallback = tmp_path / "fallback_tmp"

    orig_mkdir = Path.mkdir

    def fake_mkdir(self: Path, *args, **kwargs):
        if self == unwritable:
            raise PermissionError("Read-only filesystem")
        return orig_mkdir(self, *args, **kwargs)

    monkeypatch.setattr(Path, "mkdir", fake_mkdir)
    chosen = lc_service._resolve_writable_cache_dir(unwritable, fallback_dir=fallback)
    assert chosen == fallback
    assert (fallback / "_fits").is_dir()

