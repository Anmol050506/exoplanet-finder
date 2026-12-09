from typing import Any
from pydantic import BaseModel, Field


class PlanetRecord(BaseModel):
    pl_name: str
    hostname: str | None = None
    discoverymethod: str | None = None
    disc_year: int | None = None
    pl_orbper: float | None = None
    pl_rade: float | None = None
    pl_bmasse: float | None = None
    pl_eqt: float | None = None
    pl_insol: float | None = None
    sy_dist: float | None = None
    st_teff: float | None = None
    st_rad: float | None = None
    ra: float | None = None
    dec: float | None = None
    in_habitable_zone: bool = False
    is_earth_sized: bool = False


class PlanetPlotPoint(BaseModel):
    pl_name: str
    hostname: str | None = None
    discoverymethod: str | None = None
    disc_year: int | None = None
    pl_orbper: float
    pl_rade: float
    pl_eqt: float | None = None
    pl_insol: float | None = None
    sy_dist: float | None = None
    st_teff: float | None = None
    in_habitable_zone: bool = False
    is_earth_sized: bool = False


class DiscoveryMethodCount(BaseModel):
    method: str
    count: int


class PlanetsStats(BaseModel):
    total_count: int
    habitable_count: int
    earth_sized_hz_count: int
    median_radius: float | None = None
    median_period: float | None = None
    median_distance: float | None = None
    min_disc_year: int | None = None
    max_disc_year: int | None = None
    discovery_methods: list[DiscoveryMethodCount]


class PlanetsResponse(BaseModel):
    page: int
    page_size: int
    total_pages: int
    stats: PlanetsStats
    items: list[PlanetRecord]
    plot_points: list[PlanetPlotPoint]


class CandidateRecord(BaseModel):
    kepoi_name: str
    kepid: int | None = None
    kepler_name: str | None = None
    koi_disposition: str | None = None
    koi_period: float | None = None
    koi_duration: float | None = None
    koi_depth: float | None = None
    koi_prad: float | None = None
    koi_teq: float | None = None
    koi_insol: float | None = None
    koi_model_snr: float | None = None
    koi_steff: float | None = None
    koi_srad: float | None = None


class CandidatesResponse(BaseModel):
    page: int
    page_size: int
    total_count: int
    total_pages: int
    items: list[CandidateRecord]


class PredictRequest(BaseModel):
    koi_period: float | None = Field(default=None, description="Orbital period (days)")
    koi_duration: float | None = Field(default=None, description="Transit duration (hours)")
    koi_depth: float | None = Field(default=None, description="Transit depth (ppm)")
    koi_prad: float | None = Field(default=None, description="Planetary radius (Earth radii)")
    koi_teq: float | None = Field(default=None, description="Equilibrium temperature (K)")
    koi_insol: float | None = Field(default=None, description="Insolation flux (Earth flux)")
    koi_model_snr: float | None = Field(default=None, description="Transit signal-to-noise ratio")
    koi_steff: float | None = Field(default=None, description="Stellar effective temperature (K)")
    koi_srad: float | None = Field(default=None, description="Stellar radius (Solar radii)")


class FeatureContribution(BaseModel):
    feature: str
    label: str
    unit: str
    value: float | None
    baseline_median: float
    contribution: float
    importance: float
    direction: str


class PredictResponse(BaseModel):
    prediction: str
    probability: float
    confidence_band: str
    feature_contributions: list[FeatureContribution]
    imputed_features: list[str]


class CsvPredictionRow(BaseModel):
    row_index: int
    identifier: str | None = None
    prediction: str
    probability: float
    confidence_band: str
    top_driver: str | None = None
    top_driver_direction: str | None = None
    imputed_count: int = 0
    features: dict[str, float | None] = Field(default_factory=dict)


class CsvPredictResponse(BaseModel):
    total_rows: int
    confirmed_count: int
    false_positive_count: int
    mean_probability: float
    recognized_columns: list[str]
    results: list[CsvPredictionRow]


class GlobalFeatureImportance(BaseModel):
    feature: str
    label: str
    unit: str
    importance: float


class ModelMetricsResponse(BaseModel):
    model_type: str
    accuracy: float
    roc_auc: float
    precision: float
    recall: float
    f1: float
    train_samples: int
    test_samples: int
    confirmed_count: int
    false_positive_count: int
    confusion_matrix: list[list[int]]
    feature_names: list[str]
    global_feature_importances: list[GlobalFeatureImportance]
    trained_at: str


class CacheMetaResponse(BaseModel):
    last_refreshed_utc: str | None = None
    pscomppars_rows: int = 0
    koi_rows: int = 0
    cache_source: str = "unknown"
    model_loaded: bool = False
    model_metrics: dict[str, Any] | None = None


class LightCurvePoint(BaseModel):
    x: float
    flux: float
    flux_err: float | None = None


class LightCurveBinnedPoint(BaseModel):
    phase: float
    flux: float


class LightCurveMetadata(BaseModel):
    mission: str
    author: str | None = None
    sector_or_quarter: str | None = None
    cadence: str | None = None
    time_unit: str = "Time (days)"
    raw_point_count: int = 0
    transit_epoch: float | None = None
    phase_coverage_ratio: float | None = None


class LightCurveResponse(BaseModel):
    available: bool
    requested_target: str
    target: str
    period: float | None = None
    cached: bool = False
    message: str | None = None
    metadata: LightCurveMetadata | None = None
    raw_series: list[LightCurvePoint] = Field(default_factory=list)
    phase_folded: list[LightCurvePoint] = Field(default_factory=list)
    phase_binned: list[LightCurveBinnedPoint] = Field(default_factory=list)
