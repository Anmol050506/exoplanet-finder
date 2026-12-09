from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import _parse_cors_origins, create_app
from app.services.ml_model import train_and_save_model
from app.services.planets import enrich_planets_df


def _build_mock_planets_df() -> pd.DataFrame:
    df = pd.DataFrame(
        [
            {
                "pl_name": "Kepler-442 b",
                "hostname": "Kepler-442",
                "discoverymethod": "Transit",
                "disc_year": 2015,
                "pl_orbper": 112.305,
                "pl_rade": 1.34,
                "pl_bmasse": np.nan,
                "pl_eqt": 233.0,
                "pl_insol": 0.70,
                "sy_dist": 370.0,
                "st_teff": 4402.0,
                "st_rad": 0.60,
                "ra": 285.3,
                "dec": 39.28,
            },
            {
                "pl_name": "51 Peg b",
                "hostname": "51 Peg",
                "discoverymethod": "Radial Velocity",
                "disc_year": 1995,
                "pl_orbper": 4.231,
                "pl_rade": 14.3,
                "pl_bmasse": 150.0,
                "pl_eqt": 1284.0,
                "pl_insol": 1200.0,
                "sy_dist": 15.46,
                "st_teff": 5793.0,
                "st_rad": 1.20,
                "ra": 344.3,
                "dec": 20.76,
            },
            {
                "pl_name": "Gliese 667 C c",
                "hostname": "Gliese 667 C",
                "discoverymethod": "Radial Velocity",
                "disc_year": 2011,
                "pl_orbper": 28.14,
                "pl_rade": 1.54,
                "pl_bmasse": 3.8,
                "pl_eqt": np.nan,
                "pl_insol": 0.88,
                "sy_dist": 7.24,
                "st_teff": 3350.0,
                "st_rad": 0.42,
                "ra": 259.7,
                "dec": -34.9,
            },
        ]
    )
    return enrich_planets_df(df)


def _build_mock_koi_df() -> pd.DataFrame:
    rng = np.random.default_rng(7)
    rows = []
    for i in range(25):
        rows.append(
            {
                "kepoi_name": f"K01{i:02d}.01",
                "kepler_name": f"Kepler-{i} b",
                "koi_disposition": "CONFIRMED",
                "koi_period": float(rng.uniform(5.0, 90.0)),
                "koi_duration": float(rng.uniform(2.0, 7.0)),
                "koi_depth": float(rng.uniform(200.0, 1500.0)),
                "koi_prad": float(rng.uniform(1.0, 3.5)),
                "koi_teq": float(rng.uniform(260.0, 900.0)),
                "koi_insol": float(rng.uniform(0.6, 80.0)),
                "koi_model_snr": float(rng.uniform(25.0, 80.0)),
                "koi_steff": float(rng.uniform(4600.0, 6100.0)),
                "koi_srad": float(rng.uniform(0.75, 1.2)),
            }
        )
    for i in range(25):
        rows.append(
            {
                "kepoi_name": f"K02{i:02d}.01",
                "kepler_name": None,
                "koi_disposition": "FALSE POSITIVE",
                "koi_period": float(rng.uniform(0.6, 20.0)),
                "koi_duration": float(rng.uniform(4.0, 15.0)),
                "koi_depth": float(rng.uniform(20000.0, 90000.0)),
                "koi_prad": float(rng.uniform(15.0, 40.0)),
                "koi_teq": float(rng.uniform(1000.0, 2200.0)),
                "koi_insol": float(rng.uniform(500.0, 5000.0)),
                "koi_model_snr": float(rng.uniform(4.0, 22.0)),
                "koi_steff": float(rng.uniform(5400.0, 6800.0)),
                "koi_srad": float(rng.uniform(1.1, 2.5)),
            }
        )
    rows.append(
        {
            "kepoi_name": "K09999.01",
            "kepler_name": None,
            "koi_disposition": "CANDIDATE",
            "koi_period": 110.5,
            "koi_duration": 4.8,
            "koi_depth": 410.0,
            "koi_prad": 1.45,
            "koi_teq": 295.0,
            "koi_insol": 1.15,
            "koi_model_snr": 48.2,
            "koi_steff": np.nan,
            "koi_srad": 0.88,
        }
    )
    return pd.DataFrame(rows)


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    app = create_app()
    planets_df = _build_mock_planets_df()
    koi_df = _build_mock_koi_df()
    model_bundle = train_and_save_model(koi_df, model_path=tmp_path / "koi.joblib")

    app.state.planets_df = planets_df
    app.state.koi_df = koi_df
    app.state.model_bundle = model_bundle
    app.state.cache_meta = {"cache_source": "test_fixture", "pscomppars_rows": 3, "koi_rows": 51}
    return TestClient(app, raise_server_exceptions=True)


def test_planets_endpoint_filters_and_nan_safety(client: TestClient) -> None:
    resp = client.get("/api/planets")
    assert resp.status_code == 200
    assert "NaN" not in resp.text
    data = resp.json()
    assert data["stats"]["total_count"] == 3
    assert data["stats"]["habitable_count"] == 2
    assert data["stats"]["earth_sized_hz_count"] == 2
    assert len(data["plot_points"]) == 3

    hz_resp = client.get("/api/planets", params={"habitable_only": "true", "discoverymethod": "Transit"})
    assert hz_resp.status_code == 200
    hz_data = hz_resp.json()
    assert hz_data["stats"]["total_count"] == 1
    assert hz_data["items"][0]["pl_name"] == "Kepler-442 b"
    assert hz_data["items"][0]["pl_bmasse"] is None

    single = client.get("/api/planets/Kepler-442%20b")
    assert single.status_code == 200
    assert single.json()["hostname"] == "Kepler-442"


def test_candidates_and_predict_endpoints(client: TestClient) -> None:
    cand_resp = client.get("/api/candidates")
    assert cand_resp.status_code == 200
    assert "NaN" not in cand_resp.text
    cand_data = cand_resp.json()
    assert cand_data["total_count"] == 1
    assert cand_data["items"][0]["kepoi_name"] == "K09999.01"
    assert cand_data["items"][0]["koi_steff"] is None

    metrics_resp = client.get("/api/model-metrics")
    assert metrics_resp.status_code == 200
    assert metrics_resp.json()["accuracy"] >= 0.8

    pred_resp = client.post(
        "/api/predict",
        json={
            "koi_period": 110.5,
            "koi_duration": 4.8,
            "koi_depth": 410.0,
            "koi_prad": 1.45,
            "koi_teq": 295.0,
            "koi_model_snr": 48.2,
        },
    )
    assert pred_resp.status_code == 200
    pred_data = pred_resp.json()
    assert pred_data["prediction"] in {"CONFIRMED", "FALSE POSITIVE"}
    assert 0.0 <= pred_data["probability"] <= 1.0
    assert "koi_insol" in pred_data["imputed_features"]

    empty_resp = client.post("/api/predict", json={})
    assert empty_resp.status_code == 422


def test_predict_csv_endpoint(client: TestClient) -> None:
    csv_payload = (
        "kepoi_name,koi_period,koi_duration,koi_depth,koi_prad,koi_teq,koi_model_snr\n"
        "TEST-01,85.2,4.1,350.0,1.4,310.0,52.0\n"
        "TEST-02,1.5,10.0,65000.0,26.0,1900.0,\n"
    )
    resp = client.post(
        "/api/predict/csv",
        files={"file": ("candidates.csv", csv_payload.encode("utf-8"), "text/csv")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_rows"] == 2
    assert len(data["results"]) == 2
    assert data["results"][1]["imputed_count"] >= 1

    bad_resp = client.post(
        "/api/predict/csv",
        files={"file": ("bad.csv", b"foo,bar\n1,2\n", "text/csv")},
    )
    assert bad_resp.status_code == 400


def test_health_and_cors_configuration(monkeypatch, client: TestClient) -> None:
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    body = health_resp.json()
    assert body["ready"] is True
    assert body["planets_count"] == 3

    # Verify /api/health responds 200 even during cold warm-up before data loads
    cold_app = create_app()
    cold_app.state.init_status = "initializing"
    cold_client = TestClient(cold_app, raise_server_exceptions=True)
    cold_health = cold_client.get("/api/health")
    assert cold_health.status_code == 200
    assert cold_health.json()["ready"] is False
    assert cold_health.json()["status"] == "initializing"

    monkeypatch.setenv("CORS_ORIGINS", "https://example.vercel.app, http://localhost:3000")
    origins, allow_creds = _parse_cors_origins()
    assert origins == ["https://example.vercel.app", "http://localhost:3000"]
    assert allow_creds is True

    monkeypatch.setenv("CORS_ORIGINS", "*")
    star_origins, star_creds = _parse_cors_origins()
    assert star_origins == ["*"]
    assert star_creds is False
