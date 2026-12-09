from __future__ import annotations

from io import BytesIO

import pandas as pd
from fastapi import APIRouter, File, HTTPException, Request, UploadFile

from app.config import MODEL_FEATURES
from app.schemas import (
    CsvPredictResponse,
    ModelMetricsResponse,
    PredictRequest,
    PredictResponse,
)
from app.services.ml_model import predict_batch, predict_single
from app.utils import clean_float

router = APIRouter(prefix="/api", tags=["ml"])

MAX_CSV_ROWS = 2000


@router.post("/predict", response_model=PredictResponse)
def predict_candidate(payload: PredictRequest, request: Request) -> dict:
    bundle = getattr(request.app.state, "model_bundle", None)
    if bundle is None:
        raise HTTPException(status_code=503, detail="ML model is not ready yet.")

    feature_dict = payload.model_dump()
    if all(clean_float(feature_dict.get(feat)) is None for feat in MODEL_FEATURES):
        raise HTTPException(
            status_code=422,
            detail="Provide at least one numeric transit or stellar parameter.",
        )

    return predict_single(bundle, feature_dict)


@router.post("/predict/csv", response_model=CsvPredictResponse)
async def predict_csv(
    request: Request,
    file: UploadFile = File(...),
) -> dict:
    bundle = getattr(request.app.state, "model_bundle", None)
    if bundle is None:
        raise HTTPException(status_code=503, detail="ML model is not ready yet.")

    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a valid .csv file.")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded CSV file is empty.")

    try:
        df = pd.read_csv(BytesIO(raw_bytes))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Unable to parse CSV: {exc}") from exc

    if df.empty:
        raise HTTPException(status_code=400, detail="Uploaded CSV contains zero rows.")
    if len(df) > MAX_CSV_ROWS:
        raise HTTPException(
            status_code=400,
            detail=f"CSV exceeds maximum supported batch size of {MAX_CSV_ROWS} rows.",
        )

    try:
        return predict_batch(bundle, df)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/model-metrics", response_model=ModelMetricsResponse)
def get_model_metrics(request: Request) -> dict:
    bundle = getattr(request.app.state, "model_bundle", None)
    if bundle is None or "metrics" not in bundle:
        raise HTTPException(status_code=503, detail="Model metrics are not available yet.")
    return bundle["metrics"]
