from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from starlette.concurrency import run_in_threadpool

from app.schemas import LightCurveResponse
from app.services.lightcurve import MAST_TIMEOUT_SECONDS, get_lightcurve

router = APIRouter(prefix="/api", tags=["lightcurve"])


@router.get("/lightcurve", response_model=LightCurveResponse)
async def fetch_target_lightcurve(
    request: Request,
    target: str = Query(..., min_length=1, description="Host star, KIC, or KOI name"),
    period: float | None = Query(default=None, gt=0, description="Orbital period in days"),
    mission: Literal["auto", "TESS", "Kepler"] = Query(default="auto"),
    ra: float | None = Query(default=None, ge=0.0, le=360.0, description="Right Ascension (deg)"),
    dec: float | None = Query(default=None, ge=-90.0, le=90.0, description="Declination (deg)"),
) -> dict:
    koi_df = getattr(request.app.state, "koi_df", None)
    try:
        return await asyncio.wait_for(
            run_in_threadpool(
                get_lightcurve,
                target=target,
                period=period,
                mission=mission,
                koi_df=koi_df,
                ra=ra,
                dec=dec,
            ),
            timeout=MAST_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError as exc:
        raise HTTPException(
            status_code=504,
            detail="NASA MAST light curve request timed out. Please retry.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to retrieve light curve from NASA MAST: {exc}",
        ) from exc
