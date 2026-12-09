from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from app.config import BASE_DIR
from app.routers import candidates, lightcurve, planets, predict, system
from app.services.ml_model import ensure_model_loaded
from app.services.nasa_tap import ensure_data_cached, load_koi_df, load_planets_df
from app.services.planets import enrich_planets_df

logger = logging.getLogger("exoplanet_finder")
if not logger.handlers:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

FRONTEND_DIST_DIR = BASE_DIR.parent / "frontend" / "dist"
DEFAULT_CORS_ORIGINS = "http://127.0.0.1:5173,http://localhost:5173"


def _parse_cors_origins() -> tuple[list[str], bool]:
    raw = os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS)
    origins = [item.strip() for item in raw.split(",") if item.strip()]
    if not origins:
        origins = ["http://127.0.0.1:5173", "http://localhost:5173"]
    if "*" in origins:
        return ["*"], False
    return origins, True


def _bootstrap_sync() -> dict[str, Any]:
    logger.info("Warming NASA Exoplanet Archive TAP cache...")
    meta = ensure_data_cached(force_refresh=False)
    planets_df = enrich_planets_df(load_planets_df())
    koi_df = load_koi_df()
    logger.info(
        "Loaded %d confirmed planets and %d KOI records (%s). Initializing ML classifier...",
        len(planets_df),
        len(koi_df),
        meta.get("cache_source", "unknown"),
    )
    model_bundle = ensure_model_loaded(koi_df, force_retrain=False)
    logger.info(
        "KOI classifier ready (ROC-AUC=%.4f, accuracy=%.4f).",
        model_bundle["metrics"]["roc_auc"],
        model_bundle["metrics"]["accuracy"],
    )
    return {
        "cache_meta": meta,
        "planets_df": planets_df,
        "koi_df": koi_df,
        "model_bundle": model_bundle,
    }


async def _warm_up_app_state(app: FastAPI) -> None:
    try:
        loaded = await run_in_threadpool(_bootstrap_sync)
        app.state.cache_meta = loaded["cache_meta"]
        app.state.planets_df = loaded["planets_df"]
        app.state.koi_df = loaded["koi_df"]
        app.state.model_bundle = loaded["model_bundle"]
        app.state.init_status = "ready"
        app.state.init_error = None
    except Exception as exc:
        logger.exception("Startup initialization failed: %s", exc)
        app.state.init_status = "error"
        app.state.init_error = str(exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.cache_meta = {}
    app.state.planets_df = None
    app.state.koi_df = None
    app.state.model_bundle = None
    app.state.init_status = "initializing"
    app.state.init_error = None

    init_task = asyncio.create_task(_warm_up_app_state(app))
    app.state.init_task = init_task
    try:
        yield
    finally:
        if not init_task.done():
            init_task.cancel()
            try:
                await init_task
            except asyncio.CancelledError:
                pass


def create_app() -> FastAPI:
    app = FastAPI(
        title="Exoplanet Finder API",
        version="1.0.0",
        description="NASA Exoplanet Archive TAP Explorer & ML KOI Candidate Classifier",
        lifespan=lifespan,
    )

    cors_origins, allow_credentials = _parse_cors_origins()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=allow_credentials,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(system.router)
    app.include_router(planets.router)
    app.include_router(candidates.router)
    app.include_router(predict.router)
    app.include_router(lightcurve.router)

    if FRONTEND_DIST_DIR.is_dir() and (FRONTEND_DIST_DIR / "index.html").is_file():
        assets_dir = FRONTEND_DIST_DIR / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        dist_root = FRONTEND_DIST_DIR.resolve()
        index_html = dist_root / "index.html"

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str):
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not Found")
            if full_path:
                candidate = (dist_root / full_path).resolve()
                if candidate.is_relative_to(dist_root) and candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(index_html)

    return app


app = create_app()
