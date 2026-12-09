import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  FileSpreadsheet,
  Search,
  Sliders,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  fetchCandidates,
  fetchModelMetrics,
  predictCandidate,
  predictCsv,
} from '../api/client';
import type {
  CandidateRecord,
  CandidatesResponse,
  CsvPredictResponse,
  ModelMetricsResponse,
  PredictRequest,
  PredictResponse,
} from '../types/api';
import { FeatureContributionsChart } from './FeatureContributionsChart';
import { LightCurveViewer } from './LightCurveViewer';
import { ProbabilityGauge } from './ProbabilityGauge';

type InputMode = 'candidate' | 'manual' | 'csv';

interface FeatureFieldMeta {
  key: keyof PredictRequest;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  core: boolean;
}

const FEATURE_FIELDS: FeatureFieldMeta[] = [
  { key: 'koi_period', label: 'Orbital Period', unit: 'days', min: 0.2, max: 500, step: 0.1, core: true },
  { key: 'koi_duration', label: 'Transit Duration', unit: 'hrs', min: 0.2, max: 30, step: 0.1, core: true },
  { key: 'koi_depth', label: 'Transit Depth', unit: 'ppm', min: 10, max: 100000, step: 10, core: true },
  { key: 'koi_prad', label: 'Planetary Radius', unit: 'R⊕', min: 0.3, max: 40, step: 0.1, core: true },
  { key: 'koi_teq', label: 'Equilibrium Temp', unit: 'K', min: 100, max: 3000, step: 5, core: true },
  { key: 'koi_model_snr', label: 'Transit SNR', unit: 'SNR', min: 1, max: 500, step: 0.5, core: true },
  { key: 'koi_insol', label: 'Insolation Flux', unit: 'F⊕', min: 0.05, max: 5000, step: 0.5, core: false },
  { key: 'koi_steff', label: 'Stellar Teff', unit: 'K', min: 2500, max: 9000, step: 25, core: false },
  { key: 'koi_srad', label: 'Stellar Radius', unit: 'R☉', min: 0.1, max: 5, step: 0.05, core: false },
];

const DEFAULT_MANUAL_FORM: PredictRequest = {
  koi_period: 32.4,
  koi_duration: 4.1,
  koi_depth: 520,
  koi_prad: 1.9,
  koi_teq: 480,
  koi_insol: 14.5,
  koi_model_snr: 42.0,
  koi_steff: 5600,
  koi_srad: 0.96,
};

export const CandidateFinderTab: React.FC<{ refreshTick?: number }> = ({
  refreshTick = 0,
}) => {
  const [mode, setMode] = useState<InputMode>('candidate');
  const [metrics, setMetrics] = useState<ModelMetricsResponse | null>(null);

  // NASA KOI Candidate picker state
  const [candSearch, setCandSearch] = useState('');
  const [candPage, setCandPage] = useState(1);
  const [candidatesData, setCandidatesData] = useState<CandidatesResponse | null>(null);
  const [candLoading, setCandLoading] = useState(false);
  const [selectedCandidateName, setSelectedCandidateName] = useState<string | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<CandidateRecord | null>(null);

  // Manual form + prediction result
  const [formState, setFormState] = useState<PredictRequest>(DEFAULT_MANUAL_FORM);
  const [prediction, setPrediction] = useState<PredictResponse | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [predictError, setPredictError] = useState<string | null>(null);

  // CSV batch upload state
  const [csvResult, setCsvResult] = useState<CsvPredictResponse | null>(null);
  const [csvLoading, setCsvLoading] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);

  useEffect(() => {
    fetchModelMetrics()
      .then(setMetrics)
      .catch(() => {
        // handled cleanly if backend still initializing
      });
  }, [refreshTick]);

  useEffect(() => {
    const controller = new AbortController();
    setCandLoading(true);
    const timer = window.setTimeout(() => {
      fetchCandidates(candSearch, candPage, 15, controller.signal)
        .then((res) => {
          setCandidatesData(res);
          if (!selectedCandidateName && res.items.length > 0) {
            const first = res.items[0];
            handleSelectCandidate(first);
          }
        })
        .catch((err: unknown) => {
          if ((err as Error)?.name === 'AbortError') return;
        })
        .finally(() => {
          if (!controller.signal.aborted) setCandLoading(false);
        });
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candSearch, candPage, refreshTick]);

  const runPrediction = async (payload: PredictRequest) => {
    setPredicting(true);
    setPredictError(null);
    try {
      const res = await predictCandidate(payload);
      setPrediction(res);
    } catch (err: unknown) {
      setPredictError(err instanceof Error ? err.message : 'Prediction failed.');
    } finally {
      setPredicting(false);
    }
  };

  const handleSelectCandidate = (cand: CandidateRecord) => {
    setSelectedCandidateName(cand.kepoi_name);
    setSelectedCandidate(cand);
    const payload: PredictRequest = {
      koi_period: cand.koi_period,
      koi_duration: cand.koi_duration,
      koi_depth: cand.koi_depth,
      koi_prad: cand.koi_prad,
      koi_teq: cand.koi_teq,
      koi_insol: cand.koi_insol,
      koi_model_snr: cand.koi_model_snr,
      koi_steff: cand.koi_steff,
      koi_srad: cand.koi_srad,
    };
    setFormState(payload);
    void runPrediction(payload);
  };

  const handleFieldChange = (key: keyof PredictRequest, raw: string) => {
    const parsed = raw.trim() === '' ? null : Number(raw);
    setFormState((prev) => ({
      ...prev,
      [key]: parsed !== null && Number.isFinite(parsed) ? parsed : null,
    }));
  };

  const handleCsvFile = async (file: File | undefined) => {
    if (!file) return;
    setCsvFileName(file.name);
    setCsvLoading(true);
    setCsvError(null);
    try {
      const res = await predictCsv(file);
      setCsvResult(res);
    } catch (err: unknown) {
      setCsvError(err instanceof Error ? err.message : 'CSV classification failed.');
    } finally {
      setCsvLoading(false);
    }
  };

  const downloadSampleCsv = () => {
    const csvText = [
      'kepoi_name,koi_period,koi_duration,koi_depth,koi_prad,koi_teq,koi_insol,koi_model_snr,koi_steff,koi_srad',
      'SAMPLE-EARTH-LIKE,212.4,6.1,310.0,1.42,272,0.92,41.5,5420,0.91',
      'SAMPLE-ECLIPSING-BINARY,1.34,8.9,62000.0,27.5,2040,3400,19.2,6150,1.45',
      'SAMPLE-PARTIAL-NANS,45.8,3.8,490.0,2.15,430,,36.0,,',
    ].join('\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sample_koi_candidates.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Model Evaluation Telemetry Banner */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-2 rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4">
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-cyan-400">
            <Cpu className="h-3.5 w-3.5" />
            Kepler KOI Classifier
          </div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {metrics?.model_type ?? 'Loading trained model...'}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Trained on{' '}
            {metrics
              ? `${metrics.confirmed_count.toLocaleString()} Confirmed / ${metrics.false_positive_count.toLocaleString()} False Positive`
              : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Holdout Accuracy
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-300 tabular-nums">
            {metrics ? `${(metrics.accuracy * 100).toFixed(1)}%` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Test n={metrics?.test_samples.toLocaleString() ?? '—'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            ROC-AUC
          </div>
          <div className="mt-1.5 text-2xl font-bold text-cyan-300 tabular-nums">
            {metrics ? metrics.roc_auc.toFixed(3) : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400">Discrimination score</div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            F1 Score
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-100 tabular-nums">
            {metrics ? metrics.f1.toFixed(3) : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Prec {metrics ? metrics.precision.toFixed(2) : '—'} · Rec{' '}
            {metrics ? metrics.recall.toFixed(2) : '—'}
          </div>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'candidate' as const, label: 'NASA KOI Candidates', icon: Sparkles },
          { id: 'manual' as const, label: 'Manual Transit Parameters', icon: Sliders },
          { id: 'csv' as const, label: 'Batch CSV Upload', icon: FileSpreadsheet },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-[#0b1222]/80 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {mode === 'csv' ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Batch Classify KOI CSV File
                </h3>
                <p className="text-xs text-slate-400">
                  Upload any CSV containing NASA KOI feature columns (missing values are safely imputed).
                </p>
              </div>
              <button
                type="button"
                onClick={downloadSampleCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200"
              >
                <Download className="h-3.5 w-3.5" />
                Download Sample CSV
              </button>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-8 text-center transition-colors hover:border-cyan-500/60 hover:bg-slate-900/60">
              <Upload className="h-7 w-7 text-cyan-400 mb-2" />
              <span className="text-xs font-medium text-slate-200">
                {csvLoading
                  ? 'Running batch inference...'
                  : csvFileName
                  ? `Selected: ${csvFileName} (click to upload another CSV)`
                  : 'Click to select a .csv file of KOI transit candidates'}
              </span>
              <span className="mt-1 text-[11px] text-slate-400">
                Supports koi_period, koi_duration, koi_depth, koi_prad, koi_teq, koi_insol, koi_model_snr, koi_steff, koi_srad
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => void handleCsvFile(e.target.files?.[0])}
              />
            </label>

            {csvError && (
              <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                {csvError}
              </div>
            )}
          </div>

          {csvResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-xl border border-slate-800 bg-[#0b1222]/90 p-3.5">
                  <div className="text-[11px] text-slate-400 uppercase">Total Rows</div>
                  <div className="mt-1 text-xl font-bold text-slate-100 tabular-nums">
                    {csvResult.total_rows}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-500/30 bg-[#0b1222]/90 p-3.5">
                  <div className="text-[11px] text-emerald-300 uppercase">Predicted Exoplanets</div>
                  <div className="mt-1 text-xl font-bold text-emerald-300 tabular-nums">
                    {csvResult.confirmed_count}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-500/30 bg-[#0b1222]/90 p-3.5">
                  <div className="text-[11px] text-rose-300 uppercase">False Positives</div>
                  <div className="mt-1 text-xl font-bold text-rose-300 tabular-nums">
                    {csvResult.false_positive_count}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0b1222]/90 p-3.5">
                  <div className="text-[11px] text-slate-400 uppercase">Mean Probability</div>
                  <div className="mt-1 text-xl font-bold text-cyan-300 tabular-nums">
                    {(csvResult.mean_probability * 100).toFixed(1)}%
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 overflow-hidden">
                <div className="border-b border-slate-800 px-4 py-3 text-xs text-slate-400">
                  Recognized columns:{' '}
                  <span className="text-cyan-300">
                    {csvResult.recognized_columns.join(', ')}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase text-slate-400">
                      <tr>
                        <th className="px-3 py-2.5">#</th>
                        <th className="px-3 py-2.5">Identifier</th>
                        <th className="px-3 py-2.5">Prediction</th>
                        <th className="px-3 py-2.5">Probability</th>
                        <th className="px-3 py-2.5">Confidence Band</th>
                        <th className="px-3 py-2.5">Top Driver</th>
                        <th className="px-3 py-2.5">Imputed Fields</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {csvResult.results.map((row) => (
                        <tr key={row.row_index} className="hover:bg-slate-800/40">
                          <td className="px-3 py-2 text-slate-400">{row.row_index}</td>
                          <td className="px-3 py-2 font-medium text-slate-100">
                            {row.identifier ?? `Row ${row.row_index}`}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                row.prediction === 'CONFIRMED'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {row.prediction}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-semibold text-cyan-300">
                            {(row.probability * 100).toFixed(1)}%
                          </td>
                          <td className="px-3 py-2 text-slate-300">{row.confidence_band}</td>
                          <td className="px-3 py-2 text-slate-300">
                            {row.top_driver ?? '—'}{' '}
                            {row.top_driver_direction === 'positive'
                              ? '(+)'
                              : row.top_driver_direction === 'negative'
                              ? '(-)'
                              : ''}
                          </td>
                          <td className="px-3 py-2 text-slate-400">{row.imputed_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Left Input Panel */}
          <div className="xl:col-span-5 space-y-4">
            {mode === 'candidate' ? (
              <div className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Unconfirmed NASA KOI Candidates
                    </h3>
                    <p className="text-xs text-slate-400">
                      Select any real Kepler CANDIDATE to inspect &amp; score
                    </p>
                  </div>
                  <span className="text-xs text-slate-400 tabular-nums">
                    {candidatesData?.total_count.toLocaleString() ?? '—'} total
                  </span>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={candSearch}
                    onChange={(e) => {
                      setCandSearch(e.target.value);
                      setCandPage(1);
                    }}
                    placeholder="Search KOI ID (e.g. K00755.01)..."
                    className="w-full rounded-lg border border-slate-700/90 bg-slate-950/70 py-2 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="max-h-[420px] divide-y divide-slate-800/80 overflow-y-auto rounded-lg border border-slate-800">
                  {candLoading && !candidatesData ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Loading NASA KOI candidates...
                    </div>
                  ) : (candidatesData?.items ?? []).length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      No matching candidates found.
                    </div>
                  ) : (
                    candidatesData?.items.map((cand) => {
                      const isSelected = selectedCandidateName === cand.kepoi_name;
                      return (
                        <button
                          key={cand.kepoi_name}
                          type="button"
                          onClick={() => handleSelectCandidate(cand)}
                          className={`w-full px-3 py-2.5 text-left transition-colors hover:bg-slate-800/60 ${
                            isSelected ? 'bg-cyan-500/15 border-l-2 border-cyan-400' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-cyan-300 tabular-nums">
                              {cand.kepoi_name}
                            </span>
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                              {cand.koi_disposition}
                            </span>
                          </div>
                          <div className="mt-1 grid grid-cols-3 gap-2 text-[11px] text-slate-400 tabular-nums">
                            <span>
                              P:{' '}
                              {cand.koi_period !== null
                                ? `${cand.koi_period.toFixed(1)}d`
                                : '—'}
                            </span>
                            <span>
                              R:{' '}
                              {cand.koi_prad !== null
                                ? `${cand.koi_prad.toFixed(2)} R⊕`
                                : '—'}
                            </span>
                            <span>
                              SNR:{' '}
                              {cand.koi_model_snr !== null
                                ? cand.koi_model_snr.toFixed(1)
                                : '—'}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
                  <span>
                    Page {candidatesData?.page ?? 1} of {candidatesData?.total_pages ?? 1}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={!candidatesData || candidatesData.page <= 1}
                      onClick={() => setCandPage((p) => Math.max(1, p - 1))}
                      className="rounded border border-slate-700 p-1 hover:bg-slate-800 disabled:opacity-40"
                      aria-label="Previous candidate page"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={
                        !candidatesData || candidatesData.page >= candidatesData.total_pages
                      }
                      onClick={() => setCandPage((p) => p + 1)}
                      className="rounded border border-slate-700 p-1 hover:bg-slate-800 disabled:opacity-40"
                      aria-label="Next candidate page"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runPrediction(formState);
                }}
                className="rounded-xl border border-slate-800/90 bg-[#0b1222]/90 p-4 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Transit &amp; Stellar Parameters
                    </h3>
                    <p className="text-xs text-slate-400">
                      Leave any optional parameter empty to let SimpleImputer fill the KOI median
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFormState(DEFAULT_MANUAL_FORM);
                      void runPrediction(DEFAULT_MANUAL_FORM);
                    }}
                    className="text-xs text-cyan-400 hover:underline"
                  >
                    Defaults
                  </button>
                </div>

                <div className="space-y-3">
                  {FEATURE_FIELDS.map((field) => {
                    const val = formState[field.key];
                    const sliderVal =
                      val !== null && Number.isFinite(val)
                        ? Math.min(field.max, Math.max(field.min, val))
                        : field.min;

                    return (
                      <div key={field.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <label htmlFor={`input-${field.key}`} className="text-slate-300">
                            {field.label}{' '}
                            <span className="text-slate-500">({field.unit})</span>
                            {!field.core && (
                              <span className="ml-1.5 text-[10px] text-slate-500">
                                optional
                              </span>
                            )}
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              id={`input-${field.key}`}
                              type="number"
                              step="any"
                              placeholder="NaN"
                              value={val ?? ''}
                              onChange={(e) => handleFieldChange(field.key, e.target.value)}
                              className="w-24 rounded border border-slate-700 bg-slate-950/80 px-2 py-1 text-right text-xs text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
                            />
                            {val !== null && (
                              <button
                                type="button"
                                onClick={() => handleFieldChange(field.key, '')}
                                title="Clear value (use SimpleImputer)"
                                className="text-[10px] text-slate-500 hover:text-slate-300"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="range"
                          min={field.min}
                          max={field.max}
                          step={field.step}
                          value={sliderVal}
                          aria-label={`${field.label} slider`}
                          onChange={(e) => handleFieldChange(field.key, e.target.value)}
                          className="h-1.5 w-full cursor-pointer accent-cyan-400"
                        />
                      </div>
                    );
                  })}
                </div>

                <button
                  type="submit"
                  disabled={predicting}
                  className="w-full rounded-lg bg-cyan-500 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50"
                >
                  {predicting ? 'Scoring Candidate...' : 'Predict Exoplanet Probability'}
                </button>
              </form>
            )}
          </div>

          {/* Right Prediction Telemetry Panel */}
          <div className="xl:col-span-7 space-y-4">
            {predictError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {predictError}
              </div>
            )}

            {mode === 'candidate' && selectedCandidateName && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs">
                <div>
                  Evaluating NASA KOI Candidate:{' '}
                  <span className="font-bold text-cyan-200">{selectedCandidateName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMode('manual')}
                  className="text-cyan-300 underline hover:text-cyan-200"
                >
                  Tweak Parameters Manually
                </button>
              </div>
            )}

            {prediction ? (
              <>
                <ProbabilityGauge
                  probability={prediction.probability}
                  prediction={prediction.prediction}
                  confidenceBand={prediction.confidence_band}
                />

                {prediction.imputed_features.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                    Missing inputs imputed via KOI training median (SimpleImputer):{' '}
                    <span className="font-mono">
                      {prediction.imputed_features.join(', ')}
                    </span>
                  </div>
                )}

                <FeatureContributionsChart
                  contributions={prediction.feature_contributions}
                />

                {mode === 'candidate' && selectedCandidate && (
                  <LightCurveViewer
                    target={
                      selectedCandidate.kepler_name
                        ? selectedCandidate.kepler_name.replace(/\s+[b-z]$/i, '')
                        : selectedCandidate.kepid
                        ? `KIC ${selectedCandidate.kepid}`
                        : selectedCandidate.kepoi_name
                    }
                    period={selectedCandidate.koi_period}
                    subtitle={`KOI: ${selectedCandidate.kepoi_name}${
                      selectedCandidate.kepid ? ` · KIC ${selectedCandidate.kepid}` : ''
                    }${
                      selectedCandidate.koi_period
                        ? ` · P = ${selectedCandidate.koi_period.toFixed(3)} d`
                        : ''
                    }`}
                  />
                )}
              </>
            ) : (
              <div className="flex h-80 items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#0b1222]/60 text-xs text-slate-400">
                {predicting
                  ? 'Computing exoplanet probability and feature attributions...'
                  : 'Select a NASA KOI candidate or enter transit parameters to predict.'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
