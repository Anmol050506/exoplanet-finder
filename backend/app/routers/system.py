from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from app.schemas import CacheMetaResponse
from app.services.ml_model import ensure_model_loaded
from app.services.nasa_tap import ensure_data_cached, load_koi_df, load_planets_df
from app.services.planets import enrich_planets_df

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health_check(request: Request) -> dict:
    planets_df = getattr(request.app.state, "planets_df", None)
    koi_df = getattr(request.app.state, "koi_df", None)
    model_bundle = getattr(request.app.state, "model_bundle", None)
    cache_meta = getattr(request.app.state, "cache_meta", {})
    init_status = getattr(
        request.app.state,
        "init_status",
        "ready" if (planets_df is not None and model_bundle is not None) else "initializing",
    )
    init_error = getattr(request.app.state, "init_error", None)
    ready = planets_df is not None and koi_df is not None and model_bundle is not None

    return {
        "status": "ok" if ready else init_status,
        "ready": ready,
        "init_status": init_status,
        "init_error": init_error,
        "planets_loaded": planets_df is not None,
        "planets_count": int(len(planets_df)) if planets_df is not None else 0,
        "koi_loaded": koi_df is not None,
        "koi_count": int(len(koi_df)) if koi_df is not None else 0,
        "model_loaded": model_bundle is not None,
        "cache_meta": cache_meta,
    }


@router.post("/cache/refresh", response_model=CacheMetaResponse)
def refresh_nasa_cache(
    request: Request,
    retrain: bool = Query(default=True),
) -> dict:
    try:
        meta = ensure_data_cached(force_refresh=True)
        planets_df = enrich_planets_df(load_planets_df())
        koi_df = load_koi_df()
        model_bundle = ensure_model_loaded(koi_df, force_retrain=retrain)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to refresh NASA Exoplanet Archive cache: {exc}",
        ) from exc

    request.app.state.cache_meta = meta
    request.app.state.planets_df = planets_df
    request.app.state.koi_df = koi_df
    request.app.state.model_bundle = model_bundle

    return {
        "last_refreshed_utc": meta.get("last_refreshed_utc"),
        "pscomppars_rows": int(len(planets_df)),
        "koi_rows": int(len(koi_df)),
        "cache_source": meta.get("cache_source", "nasa_tap_live"),
        "model_loaded": True,
        "model_metrics": model_bundle["metrics"],
    }
