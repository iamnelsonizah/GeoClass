'use client';

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import AnalysisProgress, { type AnalysisStages } from './AnalysisProgress';
import { ClassData, Confidence, LULC_COLORS, ResultMeta } from './types';

export const DOWNLOAD_FORMATS = [
  { id: 'geotiff', label: 'GeoTIFF raster' },
  { id: 'geojson', label: 'GeoJSON vectors' },
  { id: 'kmz', label: 'KMZ for Google Earth' },
  { id: 'kml', label: 'KML outline' },
  { id: 'png', label: 'PNG image' },
  { id: 'ipynb', label: 'Jupyter notebook' },
] as const;
export type DownloadFormat = (typeof DOWNLOAD_FORMATS)[number]['id'];

/** Same ramp the backend draws the confidence tiles with, unsure to sure */
export const CONFIDENCE_RAMP = ['#8C510A', '#D8B365', '#F6E8C3', '#C7EAE5', '#5AB4AC', '#01665E'];
const binColour = (i: number) => {
  // Tiles run from 30% to 100%; histogram bins are 10 points wide
  const t = Math.min(1, Math.max(0, (i * 10 + 5 - 30) / 70));
  return CONFIDENCE_RAMP[Math.min(CONFIDENCE_RAMP.length - 1, Math.floor(t * CONFIDENCE_RAMP.length))];
};

export interface ExtraAnalysis {
  id: string;
  label: string;
  /** Short measured result once it has run */
  result?: string | null;
  busy: boolean;
  run: () => void;
}

interface Props {
  hasArea: boolean;
  areaHa: number | null;
  period: string;
  sensorLabel: string;
  stages: AnalysisStages | null;
  statistics?: Record<string, ClassData>;
  totalAreaHa?: number;
  confidence: Confidence | null;
  meta: ResultMeta | null;
  stale: boolean;
  confidenceVisible: boolean;
  confidenceReady: boolean;
  onToggleConfidence: () => void;
  correctMode: boolean;
  correctionCount: number;
  onCorrect: () => void;
  onAnalyse: () => void;
  onCompare: () => void;
  onMonitor: () => void;
  onStudyMap: () => void;
  onReport: () => void;
  onPdf: () => void;
  generatingPdf: boolean;
  downloading: boolean;
  onDownload: (format: DownloadFormat) => void;
  extras: ExtraAnalysis[];
}

const ha = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: v < 10 ? 1 : 0 });

export default function ResultsPanel(p: Props) {
  const [format, setFormat] = useState<DownloadFormat>('geotiff');

  if (p.stages) {
    return <div className="panel-section"><AnalysisProgress stages={p.stages} sensorLabel={p.sensorLabel} areaHa={p.areaHa} /></div>;
  }

  if (!p.statistics) {
    return (
      <div className="panel-section">
        <h3 className="panel-title">{p.hasArea ? 'Ready to analyse' : 'No area yet'}</h3>
        <p className="panel-text">
          {p.hasArea
            ? `The land cover breakdown for ${p.areaHa ? `${Math.round(p.areaHa).toLocaleString()} ha` : 'your area'}, ${p.period}, will appear here.`
            : 'Draw an area on the map or search for a place. Its land cover breakdown will appear here.'}
        </p>
        {p.hasArea && (
          <button type="button" className="gc-btn gc-btn-primary mt-3 w-full" onClick={p.onAnalyse}>Analyse this area</button>
        )}
      </div>
    );
  }

  const rows = Object.entries(p.statistics)
    .map(([name, d]) => ({ name, ...d }))
    .sort((a, b) => b.area_ha - a.area_ha);
  const top = rows[0];
  const total = p.totalAreaHa ?? rows.reduce((s, r) => s + r.area_ha, 0);
  const histogramMax = Math.max(...(p.confidence?.histogram_ha ?? [1]), 1);

  return (
    <>
      <section className="panel-section" data-tour="results">
        <h3 className="panel-headline">
          {top.name} is the largest cover, {Math.round(top.percentage)}% of {ha(total)} ha
        </h3>
        <p className="panel-text">{p.period}, {p.sensorLabel}{p.meta?.scale_m ? `, ${p.meta.scale_m} m pixels` : ''}</p>
        {p.stale && (
          <div className="panel-note">
            Settings have changed since this ran.
            <button type="button" onClick={p.onAnalyse}>Run again</button>
          </div>
        )}

        <div className="cover-bar" aria-hidden="true">
          {rows.map((r) => <i key={r.name} style={{ flexGrow: Math.max(r.percentage, 0.4), background: LULC_COLORS[r.name] }} />)}
        </div>
        <table className="cover-table">
          <thead>
            <tr><th>Class</th><th>Hectares</th><th>Share</th>{p.confidence && <th>Confidence</th>}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td><i style={{ background: LULC_COLORS[r.name] }} />{r.name}</td>
                <td>{ha(r.area_ha)}</td>
                <td>{r.percentage < 1 ? r.percentage.toFixed(1) : Math.round(r.percentage)}%</td>
                {p.confidence && <td>{p.confidence.by_class[r.name] != null ? `${Math.round(p.confidence.by_class[r.name])}%` : ''}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {p.confidence && (
        <section className="panel-section" data-tour="confidence">
          <div className="flex items-center justify-between gap-3">
            <h4 className="panel-subtitle">How sure the classifier is</h4>
            <button type="button" className="gc-btn gc-btn-sm" aria-pressed={p.confidenceVisible} disabled={!p.confidenceReady} onClick={p.onToggleConfidence}>
              {p.confidenceVisible ? 'Hide on map' : 'Show on map'}
            </button>
          </div>
          <div className="confidence-hist" role="img" aria-label={`Average confidence ${Math.round(p.confidence.mean)} percent`}>
            {p.confidence.histogram_ha.map((v, i) => (
              <i key={i} title={`${i * 10} to ${i * 10 + 10}% sure: ${ha(v)} ha`} style={{ height: `${v > 0 ? Math.max(3, (v / histogramMax) * 100) : 0}%`, background: binColour(i) }} />
            ))}
          </div>
          <div className="flex justify-between text-[11px] text-[#5E6963]"><span>0%, guessing</span><span>100%, certain</span></div>
          <p className="panel-text">
            {Math.round(p.confidence.mean)}% on average. In {Math.round(p.confidence.below_50_pct)}% of the area the winning class got under half the vote, so check those places first.
            {p.meta?.validation_accuracy != null && (
              p.meta.training_source === 'agreed_maps'
                ? <> On {p.meta.validation_samples ?? 'some'} test points where two published maps agree, this one matched them {Math.round(p.meta.validation_accuracy)}% of the time. Those are the easier places, so expect lower accuracy overall.</>
                : <> On {p.meta.validation_samples ?? 'some'} of your samples kept aside, the map was right {Math.round(p.meta.validation_accuracy)}% of the time.</>
            )}
          </p>
        </section>
      )}

      <section className="panel-section" data-tour="correct">
        <h4 className="panel-subtitle">See a mistake?</h4>
        <p className="panel-text">Click the wrong spots, pick the right class, and run it again with your corrections.</p>
        <button type="button" className="gc-btn mt-2.5 w-full" aria-pressed={p.correctMode} onClick={p.onCorrect}>
          {p.correctMode ? 'Stop correcting' : p.correctionCount ? `Correct the map (${p.correctionCount} so far)` : 'Correct the map'}
        </button>
      </section>

      <section className="panel-section" data-tour="next">
        <h4 className="panel-subtitle">Take it further</h4>
        <ul className="action-list">
          <li><button type="button" onClick={p.onCompare}><b>Compare</b><span>Another date or another area, side by side</span></button></li>
          <li><button type="button" onClick={p.onMonitor}><b>Watch for change</b><span>Check this area on a schedule and get alerts</span></button></li>
          <li><button type="button" onClick={p.onReport}><b>Full report</b><span>Charts, further analyses and how it was made</span></button></li>
          <li><button type="button" onClick={p.onStudyMap}><b>Study area map</b><span>Print-ready map with scale and legend</span></button></li>
        </ul>
      </section>

      <section className="panel-section">
        <h4 className="panel-subtitle">Download</h4>
        <div className="mt-2.5 flex gap-2">
          <select className="gc-field min-w-0 flex-1" value={format} onChange={(e) => setFormat(e.target.value as DownloadFormat)} aria-label="File format">
            {DOWNLOAD_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
          <button type="button" className="gc-btn" disabled={p.downloading} onClick={() => p.onDownload(format)}>{p.downloading ? 'Saving…' : 'Save'}</button>
        </div>
        <button type="button" className="gc-btn mt-2 w-full" disabled={p.generatingPdf} onClick={p.onPdf}>{p.generatingPdf ? 'Preparing PDF…' : 'PDF briefing'}</button>
      </section>

      <section className="panel-section">
        <h4 className="panel-subtitle">Further analyses</h4>
        <ExtraList items={p.extras} />
      </section>
    </>
  );
}

export function ExtraList({ items }: { items: ExtraAnalysis[] }) {
  return (
    <ul className="extra-list">
      {items.map((x) => (
        <li key={x.id}>
          <span><b>{x.label}</b>{x.result && <small>{x.result}</small>}</span>
          <button type="button" className="gc-btn gc-btn-sm" onClick={x.run} disabled={x.busy} aria-label={`${x.result ? 'Run again' : 'Run'}: ${x.label}`}>
            {x.busy ? <Loader2 className="animate-spin" /> : x.result ? 'Again' : 'Run'}
          </button>
        </li>
      ))}
    </ul>
  );
}
