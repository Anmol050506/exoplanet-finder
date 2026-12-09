from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline

from app.config import FEATURE_METADATA, MODEL_FEATURES, MODEL_PATH
from app.utils import clean_float


def get_confidence_band(probability: float) -> str:
    """Map predicted exoplanet probability to human-readable confidence band."""
    if probability >= 0.80:
        return "High Confidence Exoplanet"
    if probability >= 0.55:
        return "Moderate Exoplanet Candidate"
    if probability >= 0.45:
        return "Borderline / Uncertain"
    if probability >= 0.20:
        return "Moderate False Positive"
    return "High Confidence False Positive"


def _prepare_feature_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Extract MODEL_FEATURES columns as finite floats or NaN."""
    frame = pd.DataFrame(index=df.index)
    for col in MODEL_FEATURES:
        if col in df.columns:
            series = pd.to_numeric(df[col], errors="coerce").astype(float)
            series = series.replace([np.inf, -np.inf], np.nan)
        else:
            series = pd.Series(np.nan, index=df.index, dtype=float)
        frame[col] = series
    return frame


def train_and_save_model(
    koi_df: pd.DataFrame,
    model_path: Path = MODEL_PATH,
) -> dict[str, Any]:
    """
    Train a SimpleImputer + HistGradientBoostingClassifier on NASA KOI
    CONFIRMED vs FALSE POSITIVE records and persist to disk.
    """
    labeled = koi_df[
        koi_df["koi_disposition"].isin(["CONFIRMED", "FALSE POSITIVE"])
    ].copy()
    if len(labeled) < 20:
        raise ValueError(
            f"Not enough labeled KOI rows to train model (found {len(labeled)})."
        )

    X = _prepare_feature_frame(labeled)
    y = (labeled["koi_disposition"] == "CONFIRMED").astype(int).to_numpy()

    confirmed_count = int((y == 1).sum())
    false_positive_count = int((y == 0).sum())
    if confirmed_count < 5 or false_positive_count < 5:
        raise ValueError("Both CONFIRMED and FALSE POSITIVE classes need >= 5 samples.")

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=0.2,
        random_state=42,
        stratify=y,
    )

    min_samples_leaf = min(20, max(2, len(X_train) // 10))
    pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            (
                "classifier",
                HistGradientBoostingClassifier(
                    max_iter=250,
                    learning_rate=0.06,
                    max_leaf_nodes=31,
                    min_samples_leaf=min_samples_leaf,
                    random_state=42,
                ),
            ),
        ]
    )
    pipeline.fit(X_train, y_train)

    y_pred = pipeline.predict(X_test)
    y_prob = pipeline.predict_proba(X_test)[:, 1]

    accuracy = float(accuracy_score(y_test, y_pred))
    precision = float(precision_score(y_test, y_pred, zero_division=0))
    recall = float(recall_score(y_test, y_pred, zero_division=0))
    f1 = float(f1_score(y_test, y_pred, zero_division=0))
    roc_auc = (
        float(roc_auc_score(y_test, y_prob))
        if len(np.unique(y_test)) > 1
        else accuracy
    )
    cm = confusion_matrix(y_test, y_pred, labels=[0, 1]).tolist()

    perm = permutation_importance(
        pipeline,
        X_test,
        y_test,
        n_repeats=5,
        random_state=42,
        scoring="roc_auc" if len(np.unique(y_test)) > 1 else "accuracy",
    )
    raw_importances = np.maximum(perm.importances_mean, 0.0)
    total_imp = float(raw_importances.sum())
    if total_imp > 0:
        norm_importances = raw_importances / total_imp
    else:
        norm_importances = np.full(len(MODEL_FEATURES), 1.0 / len(MODEL_FEATURES))

    global_feature_importances = [
        {
            "feature": feat,
            "label": FEATURE_METADATA[feat]["label"],
            "unit": FEATURE_METADATA[feat]["unit"],
            "importance": round(float(imp), 6),
        }
        for feat, imp in zip(MODEL_FEATURES, norm_importances)
    ]
    global_feature_importances.sort(key=lambda item: item["importance"], reverse=True)

    imputer: SimpleImputer = pipeline.named_steps["imputer"]
    feature_medians = {
        feat: float(med) if np.isfinite(med) else 0.0
        for feat, med in zip(MODEL_FEATURES, imputer.statistics_)
    }
    importance_map = {
        item["feature"]: item["importance"] for item in global_feature_importances
    }

    trained_at = datetime.now(timezone.utc).isoformat()
    metrics = {
        "model_type": "HistGradientBoostingClassifier + SimpleImputer(median)",
        "accuracy": round(accuracy, 4),
        "roc_auc": round(roc_auc, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "train_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "confirmed_count": confirmed_count,
        "false_positive_count": false_positive_count,
        "confusion_matrix": [[int(c) for c in row] for row in cm],
        "feature_names": list(MODEL_FEATURES),
        "global_feature_importances": global_feature_importances,
        "trained_at": trained_at,
    }

    bundle: dict[str, Any] = {
        "pipeline": pipeline,
        "feature_names": list(MODEL_FEATURES),
        "feature_medians": feature_medians,
        "importance_map": importance_map,
        "metrics": metrics,
    }

    model_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = model_path.with_suffix(".joblib.tmp")
    joblib.dump(bundle, tmp_path)
    tmp_path.replace(model_path)
    return bundle


def ensure_model_loaded(
    koi_df: pd.DataFrame,
    model_path: Path = MODEL_PATH,
    force_retrain: bool = False,
) -> dict[str, Any]:
    """Load persisted KOI classifier bundle or train it if absent."""
    if not force_retrain and model_path.exists() and model_path.stat().st_size > 0:
        bundle = joblib.load(model_path)
        if (
            isinstance(bundle, dict)
            and "pipeline" in bundle
            and "metrics" in bundle
            and bundle.get("feature_names") == MODEL_FEATURES
        ):
            return bundle
    return train_and_save_model(koi_df, model_path=model_path)


def predict_single(bundle: dict[str, Any], features: dict[str, float | None]) -> dict[str, Any]:
    """Run prediction on a single feature dictionary and compute local contributions."""
    pipeline: Pipeline = bundle["pipeline"]
    imputer: SimpleImputer = pipeline.named_steps["imputer"]
    classifier = pipeline.named_steps["classifier"]
    medians: dict[str, float] = bundle["feature_medians"]
    importance_map: dict[str, float] = bundle["importance_map"]

    clean_row: dict[str, float] = {}
    imputed_features: list[str] = []
    for feat in MODEL_FEATURES:
        val = clean_float(features.get(feat))
        if val is None:
            imputed_features.append(feat)
            clean_row[feat] = np.nan
        else:
            clean_row[feat] = val

    X_df = pd.DataFrame([clean_row], columns=MODEL_FEATURES)
    prob = float(pipeline.predict_proba(X_df)[0, 1])
    prediction = "CONFIRMED" if prob >= 0.5 else "FALSE POSITIVE"

    x_imputed = imputer.transform(X_df)
    n_feats = len(MODEL_FEATURES)
    perturbed = np.repeat(x_imputed, n_feats, axis=0)
    for idx, feat in enumerate(MODEL_FEATURES):
        perturbed[idx, idx] = medians[feat]

    perturbed_probs = classifier.predict_proba(perturbed)[:, 1]

    contributions: list[dict[str, Any]] = []
    for idx, feat in enumerate(MODEL_FEATURES):
        raw_val = clean_float(features.get(feat))
        if feat in imputed_features:
            delta = 0.0
        else:
            delta = float(prob - perturbed_probs[idx])
        direction = (
            "positive" if delta > 1e-5 else ("negative" if delta < -1e-5 else "neutral")
        )
        contributions.append(
            {
                "feature": feat,
                "label": FEATURE_METADATA[feat]["label"],
                "unit": FEATURE_METADATA[feat]["unit"],
                "value": raw_val,
                "baseline_median": round(float(medians[feat]), 4),
                "contribution": round(delta, 4),
                "importance": round(float(importance_map.get(feat, 0.0)), 4),
                "direction": direction,
            }
        )

    contributions.sort(
        key=lambda item: (abs(item["contribution"]), item["importance"]),
        reverse=True,
    )

    return {
        "prediction": prediction,
        "probability": round(prob, 4),
        "confidence_band": get_confidence_band(prob),
        "feature_contributions": contributions,
        "imputed_features": imputed_features,
    }


def predict_batch(bundle: dict[str, Any], df: pd.DataFrame) -> dict[str, Any]:
    """Run batch prediction and top-feature attribution on a DataFrame."""
    pipeline: Pipeline = bundle["pipeline"]
    imputer: SimpleImputer = pipeline.named_steps["imputer"]
    classifier = pipeline.named_steps["classifier"]
    medians: dict[str, float] = bundle["feature_medians"]

    recognized_columns = [col for col in MODEL_FEATURES if col in df.columns]
    if not recognized_columns:
        raise ValueError(
            "Uploaded CSV contains none of the required KOI feature columns: "
            + ", ".join(MODEL_FEATURES)
        )

    X_df = _prepare_feature_frame(df)
    probs = pipeline.predict_proba(X_df)[:, 1]
    x_imputed = imputer.transform(X_df)

    n_rows = len(X_df)
    n_feats = len(MODEL_FEATURES)
    median_vec = np.array([medians[f] for f in MODEL_FEATURES], dtype=float)

    # Vectorized leave-one-feature-to-median perturbation across all rows
    perturbed = np.repeat(x_imputed, n_feats, axis=0)
    row_offsets = np.arange(n_rows) * n_feats
    for f_idx in range(n_feats):
        perturbed[row_offsets + f_idx, f_idx] = median_vec[f_idx]
    perturbed_probs = classifier.predict_proba(perturbed)[:, 1].reshape(n_rows, n_feats)

    id_col = None
    for candidate_col in ("kepoi_name", "kepler_name", "pl_name", "id", "name"):
        if candidate_col in df.columns:
            id_col = candidate_col
            break

    missing_mask = X_df.isna().to_numpy()
    results: list[dict[str, Any]] = []
    confirmed_count = 0

    for row_idx in range(n_rows):
        prob = float(probs[row_idx])
        is_confirmed = prob >= 0.5
        if is_confirmed:
            confirmed_count += 1

        deltas = prob - perturbed_probs[row_idx]
        deltas[missing_mask[row_idx]] = 0.0
        top_idx = int(np.argmax(np.abs(deltas)))
        top_feat = MODEL_FEATURES[top_idx]
        top_delta = float(deltas[top_idx])
        top_dir = (
            "positive"
            if top_delta > 1e-5
            else ("negative" if top_delta < -1e-5 else "neutral")
        )

        identifier = None
        if id_col is not None:
            raw_id = df.iloc[row_idx][id_col]
            if pd.notna(raw_id):
                identifier = str(raw_id).strip() or None

        row_features = {
            feat: clean_float(X_df.iloc[row_idx][feat]) for feat in MODEL_FEATURES
        }

        results.append(
            {
                "row_index": row_idx + 1,
                "identifier": identifier,
                "prediction": "CONFIRMED" if is_confirmed else "FALSE POSITIVE",
                "probability": round(prob, 4),
                "confidence_band": get_confidence_band(prob),
                "top_driver": FEATURE_METADATA[top_feat]["label"],
                "top_driver_direction": top_dir,
                "imputed_count": int(missing_mask[row_idx].sum()),
                "features": row_features,
            }
        )

    false_positive_count = n_rows - confirmed_count
    mean_probability = round(float(np.mean(probs)), 4) if n_rows else 0.0

    return {
        "total_rows": n_rows,
        "confirmed_count": confirmed_count,
        "false_positive_count": false_positive_count,
        "mean_probability": mean_probability,
        "recognized_columns": recognized_columns,
        "results": results,
    }
