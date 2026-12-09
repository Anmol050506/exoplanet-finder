from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from app.config import MODEL_FEATURES
from app.services.ml_model import (
    ensure_model_loaded,
    predict_batch,
    predict_single,
    train_and_save_model,
)


def _make_synthetic_koi_df() -> pd.DataFrame:
    rng = np.random.default_rng(42)
    rows = []
    for i in range(40):
        # Confirmed exoplanets: smaller radii, solid SNR, moderate depth
        rows.append(
            {
                "kepoi_name": f"K001{i:02d}.01",
                "kepler_name": f"Kepler-{100 + i} b",
                "koi_disposition": "CONFIRMED",
                "koi_period": float(rng.uniform(3.0, 120.0)),
                "koi_duration": float(rng.uniform(1.5, 8.0)),
                "koi_depth": float(rng.uniform(150.0, 1800.0)),
                "koi_prad": float(rng.uniform(0.9, 4.0)),
                "koi_teq": float(rng.uniform(250.0, 950.0)),
                "koi_insol": np.nan if i % 4 == 0 else float(rng.uniform(0.5, 150.0)),
                "koi_model_snr": float(rng.uniform(20.0, 90.0)),
                "koi_steff": np.nan if i % 5 == 0 else float(rng.uniform(4500.0, 6200.0)),
                "koi_srad": float(rng.uniform(0.7, 1.3)),
            }
        )
    for i in range(40):
        # False positives: huge radii/depths (eclipsing binaries), low/noisy or extreme features
        rows.append(
            {
                "kepoi_name": f"K002{i:02d}.01",
                "kepler_name": None,
                "koi_disposition": "FALSE POSITIVE",
                "koi_period": float(rng.uniform(0.5, 40.0)),
                "koi_duration": float(rng.uniform(3.0, 18.0)),
                "koi_depth": float(rng.uniform(15000.0, 95000.0)),
                "koi_prad": float(rng.uniform(12.0, 45.0)),
                "koi_teq": np.nan if i % 4 == 0 else float(rng.uniform(900.0, 2500.0)),
                "koi_insol": float(rng.uniform(400.0, 6000.0)),
                "koi_model_snr": float(rng.uniform(5.0, 25.0)),
                "koi_steff": float(rng.uniform(5200.0, 7000.0)),
                "koi_srad": np.nan if i % 3 == 0 else float(rng.uniform(1.0, 2.8)),
            }
        )
    return pd.DataFrame(rows)


def test_train_persist_and_predict_with_nan_imputation(tmp_path: Path) -> None:
    koi_df = _make_synthetic_koi_df()
    model_path = tmp_path / "koi_classifier.joblib"

    bundle = train_and_save_model(koi_df, model_path=model_path)
    assert model_path.exists()
    assert bundle["metrics"]["roc_auc"] >= 0.85
    assert bundle["metrics"]["train_samples"] == 64
    assert bundle["metrics"]["test_samples"] == 16
    assert len(bundle["metrics"]["global_feature_importances"]) == len(MODEL_FEATURES)

    reloaded = ensure_model_loaded(koi_df, model_path=model_path)
    assert reloaded["metrics"]["trained_at"] == bundle["metrics"]["trained_at"]

    # Predict with deliberate None/NaN values to exercise SimpleImputer
    res = predict_single(
        reloaded,
        {
            "koi_period": 18.4,
            "koi_duration": 3.2,
            "koi_depth": 420.0,
            "koi_prad": 1.8,
            "koi_teq": 410.0,
            "koi_insol": None,
            "koi_model_snr": 55.0,
            "koi_steff": None,
            "koi_srad": None,
        },
    )
    assert res["prediction"] in {"CONFIRMED", "FALSE POSITIVE"}
    assert 0.0 <= res["probability"] <= 1.0
    assert set(res["imputed_features"]) == {"koi_insol", "koi_steff", "koi_srad"}
    assert len(res["feature_contributions"]) == len(MODEL_FEATURES)


def test_predict_batch_handles_subset_columns_and_nans(tmp_path: Path) -> None:
    koi_df = _make_synthetic_koi_df()
    bundle = train_and_save_model(koi_df, model_path=tmp_path / "koi.joblib")

    csv_df = pd.DataFrame(
        [
            {
                "kepoi_name": "CAND-1",
                "koi_period": 15.0,
                "koi_depth": 400.0,
                "koi_prad": 1.7,
                "koi_model_snr": 60.0,
            },
            {
                "kepoi_name": "CAND-2",
                "koi_period": 1.2,
                "koi_depth": 50000.0,
                "koi_prad": 28.0,
                "koi_model_snr": np.nan,
            },
        ]
    )
    batch = predict_batch(bundle, csv_df)
    assert batch["total_rows"] == 2
    assert batch["confirmed_count"] + batch["false_positive_count"] == 2
    assert batch["results"][0]["identifier"] == "CAND-1"
    assert batch["results"][1]["imputed_count"] >= 5
