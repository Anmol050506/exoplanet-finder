export interface PlanetRecord {
  pl_name: string;
  hostname: string | null;
  discoverymethod: string | null;
  disc_year: number | null;
  pl_orbper: number | null;
  pl_rade: number | null;
  pl_bmasse: number | null;
  pl_eqt: number | null;
  pl_insol: number | null;
  sy_dist: number | null;
  st_teff: number | null;
  st_rad: number | null;
  ra: number | null;
  dec: number | null;
  in_habitable_zone: boolean;
  is_earth_sized: boolean;
}

export interface PlanetPlotPoint {
  pl_name: string;
  hostname: string | null;
  discoverymethod: string | null;
  disc_year: number | null;
  pl_orbper: number;
  pl_rade: number;
  pl_eqt: number | null;
  pl_insol: number | null;
  sy_dist: number | null;
  st_teff: number | null;
  in_habitable_zone: boolean;
  is_earth_sized: boolean;
}

export interface DiscoveryMethodCount {
  method: string;
  count: number;
}

export interface PlanetsStats {
  total_count: number;
  habitable_count: number;
  earth_sized_hz_count: number;
  median_radius: number | null;
  median_period: number | null;
  median_distance: number | null;
  min_disc_year: number | null;
  max_disc_year: number | null;
  discovery_methods: DiscoveryMethodCount[];
}

export interface PlanetsResponse {
  page: number;
  page_size: number;
  total_pages: number;
  stats: PlanetsStats;
  items: PlanetRecord[];
  plot_points: PlanetPlotPoint[];
}

export interface PlanetFilters {
  search: string;
  discoverymethod: string;
  min_radius: string;
  max_radius: string;
  min_period: string;
  max_period: string;
  min_teff: string;
  max_teff: string;
  min_dist: string;
  max_dist: string;
  habitable_only: boolean;
  sort_by: string;
  sort_order: 'asc' | 'desc';
  page: number;
  page_size: number;
}

export interface CandidateRecord {
  kepoi_name: string;
  kepid: number | null;
  kepler_name: string | null;
  koi_disposition: string | null;
  koi_period: number | null;
  koi_duration: number | null;
  koi_depth: number | null;
  koi_prad: number | null;
  koi_teq: number | null;
  koi_insol: number | null;
  koi_model_snr: number | null;
  koi_steff: number | null;
  koi_srad: number | null;
}

export interface CandidatesResponse {
  page: number;
  page_size: number;
  total_count: number;
  total_pages: number;
  items: CandidateRecord[];
}

export interface PredictRequest {
  koi_period: number | null;
  koi_duration: number | null;
  koi_depth: number | null;
  koi_prad: number | null;
  koi_teq: number | null;
  koi_insol: number | null;
  koi_model_snr: number | null;
  koi_steff: number | null;
  koi_srad: number | null;
}

export interface FeatureContribution {
  feature: string;
  label: string;
  unit: string;
  value: number | null;
  baseline_median: number;
  contribution: number;
  importance: number;
  direction: 'positive' | 'negative' | 'neutral';
}

export interface PredictResponse {
  prediction: string;
  probability: number;
  confidence_band: string;
  feature_contributions: FeatureContribution[];
  imputed_features: string[];
}

export interface CsvPredictionRow {
  row_index: number;
  identifier: string | null;
  prediction: string;
  probability: number;
  confidence_band: string;
  top_driver: string | null;
  top_driver_direction: string | null;
  imputed_count: number;
  features: Record<string, number | null>;
}

export interface CsvPredictResponse {
  total_rows: number;
  confirmed_count: number;
  false_positive_count: number;
  mean_probability: number;
  recognized_columns: string[];
  results: CsvPredictionRow[];
}

export interface GlobalFeatureImportance {
  feature: string;
  label: string;
  unit: string;
  importance: number;
}

export interface ModelMetricsResponse {
  model_type: string;
  accuracy: number;
  roc_auc: number;
  precision: number;
  recall: number;
  f1: number;
  train_samples: number;
  test_samples: number;
  confirmed_count: number;
  false_positive_count: number;
  confusion_matrix: number[][];
  feature_names: string[];
  global_feature_importances: GlobalFeatureImportance[];
  trained_at: string;
}

export interface HealthResponse {
  status: string;
  ready?: boolean;
  init_status?: string;
  init_error?: string | null;
  planets_loaded: boolean;
  planets_count: number;
  koi_loaded: boolean;
  koi_count: number;
  model_loaded: boolean;
  cache_meta: {
    last_refreshed_utc?: string;
    pscomppars_rows?: number;
    koi_rows?: number;
    cache_source?: string;
  };
}

export interface CacheRefreshResponse {
  last_refreshed_utc: string | null;
  pscomppars_rows: number;
  koi_rows: number;
  cache_source: string;
  model_loaded: boolean;
  model_metrics: ModelMetricsResponse | null;
}

export type LightCurveMission = 'auto' | 'TESS' | 'Kepler';

export interface LightCurvePoint {
  x: number;
  flux: number;
  flux_err: number | null;
}

export interface LightCurveBinnedPoint {
  phase: number;
  flux: number;
}

export interface LightCurveMetadata {
  mission: string;
  author: string | null;
  sector_or_quarter: string | null;
  cadence: string | null;
  time_unit: string;
  raw_point_count: number;
  transit_epoch: number | null;
  phase_coverage_ratio: number | null;
}

export interface LightCurveResponse {
  available: boolean;
  requested_target: string;
  target: string;
  period: number | null;
  cached: boolean;
  message: string | null;
  metadata: LightCurveMetadata | null;
  raw_series: LightCurvePoint[];
  phase_folded: LightCurvePoint[];
  phase_binned: LightCurveBinnedPoint[];
}
