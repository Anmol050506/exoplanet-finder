from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from app.schemas import PlanetRecord, PlanetsResponse
from app.services.planets import (
    PLANET_BOOL_COLS,
    PLANET_INT_COLS,
    PLANET_STR_COLS,
    query_planets,
)
from app.utils import sanitize_dataframe_records

router = APIRouter(prefix="/api/planets", tags=["planets"])


@router.get("", response_model=PlanetsResponse)
def list_planets(
    request: Request,
    search: str | None = Query(default=None),
    discoverymethod: str | None = Query(default=None),
    min_radius: float | None = Query(default=None),
    max_radius: float | None = Query(default=None),
    min_period: float | None = Query(default=None),
    max_period: float | None = Query(default=None),
    min_teff: float | None = Query(default=None),
    max_teff: float | None = Query(default=None),
    min_dist: float | None = Query(default=None),
    max_dist: float | None = Query(default=None),
    habitable_only: bool = Query(default=False),
    sort_by: str = Query(default="pl_name"),
    sort_order: str = Query(default="asc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=500),
) -> dict:
    df = getattr(request.app.state, "planets_df", None)
    if df is None:
        raise HTTPException(status_code=503, detail="Planet dataset not initialized yet.")

    return query_planets(
        df,
        search=search,
        discoverymethod=discoverymethod,
        min_radius=min_radius,
        max_radius=max_radius,
        min_period=min_period,
        max_period=max_period,
        min_teff=min_teff,
        max_teff=max_teff,
        min_dist=min_dist,
        max_dist=max_dist,
        habitable_only=habitable_only,
        sort_by=sort_by,
        sort_order=sort_order,
        page=page,
        page_size=page_size,
    )


@router.get("/{pl_name}", response_model=PlanetRecord)
def get_planet(pl_name: str, request: Request) -> dict:
    df = getattr(request.app.state, "planets_df", None)
    if df is None:
        raise HTTPException(status_code=503, detail="Planet dataset not initialized yet.")

    exact = df[df["pl_name"] == pl_name]
    if exact.empty:
        lowered = pl_name.strip().lower()
        exact = df[df["pl_name"].fillna("").str.lower() == lowered]
    if exact.empty:
        raise HTTPException(status_code=404, detail=f"Planet '{pl_name}' not found.")

    records = sanitize_dataframe_records(
        exact.iloc[[0]],
        int_cols=PLANET_INT_COLS,
        str_cols=PLANET_STR_COLS,
        bool_cols=PLANET_BOOL_COLS,
    )
    return records[0]
