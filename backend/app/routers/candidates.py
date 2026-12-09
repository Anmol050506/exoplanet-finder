from __future__ import annotations

import math

from fastapi import APIRouter, HTTPException, Query, Request

from app.schemas import CandidatesResponse
from app.utils import sanitize_dataframe_records

router = APIRouter(prefix="/api/candidates", tags=["candidates"])

KOI_STR_COLS = {"kepoi_name", "kepler_name", "koi_disposition"}
KOI_INT_COLS = {"kepid"}


@router.get("", response_model=CandidatesResponse)
def list_candidates(
    request: Request,
    search: str | None = Query(default=None),
    disposition: str = Query(default="CANDIDATE"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
) -> dict:
    df = getattr(request.app.state, "koi_df", None)
    if df is None:
        raise HTTPException(status_code=503, detail="KOI dataset not initialized yet.")

    filtered = df
    if disposition and disposition.strip().upper() != "ALL":
        filtered = filtered[
            filtered["koi_disposition"].fillna("") == disposition.strip().upper()
        ]

    if search and search.strip():
        needle = search.strip()
        kepoi_match = filtered["kepoi_name"].fillna("").str.contains(
            needle, case=False, regex=False
        )
        kepler_match = filtered["kepler_name"].fillna("").str.contains(
            needle, case=False, regex=False
        )
        filtered = filtered[kepoi_match | kepler_match]

    filtered = filtered.sort_values(
        by=["koi_model_snr", "kepoi_name"],
        ascending=[False, True],
        na_position="last",
        kind="mergesort",
    )

    total_count = int(len(filtered))
    total_pages = max(1, math.ceil(total_count / page_size)) if total_count else 1
    safe_page = max(1, min(page, total_pages))
    start = (safe_page - 1) * page_size
    end = start + page_size

    items = sanitize_dataframe_records(
        filtered.iloc[start:end],
        int_cols=KOI_INT_COLS,
        str_cols=KOI_STR_COLS,
    )

    return {
        "page": safe_page,
        "page_size": page_size,
        "total_count": total_count,
        "total_pages": total_pages,
        "items": items,
    }
