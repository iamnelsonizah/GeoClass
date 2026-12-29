'use client';

import React from 'react';
import DashboardCharts, { type SpectralData, type TerrainData, type WaterDynamicsData } from '@/components/DashboardCharts';
import ClimateContextCard, { type ClimateContextData } from './ClimateContextCard';
import { ExtraList, type ExtraAnalysis } from './ResultsPanel';
import { ClassData, ResultMeta } from './types';

interface Props {
  areaName: string;
  coords: number[][];
  period: string;
  sensorLabel: string;
  cloudCover: number;
  modelLabel: string;
  numTrees: number | null;
  radar: boolean;
  processingTime: number | null;
  imageQuality: { usable_pixels_percentage: number; rating: string } | null;
  meta: ResultMeta | null;
  statistics?: Record<string, ClassData>;
  totalAreaHa?: number;
  extras: ExtraAnalysis[];
  waterDynamicsData: WaterDynamicsData | null;
  terrainData: TerrainData | null;
  spectralData: SpectralData | null;
  climateData: ClimateContextData | null;
  loadingClimate: boolean;
  onClimate: () => void;
  climateOverlay: 'temp' | 'precip' | 'soil' | null;
  onClimateOverlay: (o: 'temp' | 'precip' | 'soil' | null) => void;
  onSelectLayer: (layer: string) => void;
}

/** Everything measured for this area on one scrolling page, ending with how it was made. */
export default function ReportView(p: Props) {
  const lats = p.coords.map((c) => c[1]);
  const lngs = p.coords.map((c) => c[0]);
  const facts: [string, React.ReactNode][] = [
    ['Imagery', `${p.sensorLabel}, median of cloud-free pixels`],
    ['Period', p.period],
    ['Cloud limit per scene', `${p.cloudCover}%`],
    p.imageQuality && ['Pixels usable after cloud removal', `${Math.round(p.imageQuality.usable_pixels_percentage)}%`],
    ['Method', p.modelLabel],
    p.numTrees !== null && ['Decision trees', p.numTrees],
    p.radar && ['Radar', 'Sentinel-1 added'],
    ['Training labels', p.meta?.training_source === 'custom_field_samples' ? 'Your field samples' : p.meta?.training_source === 'agreed_maps' ? 'Places where Dynamic World and ESA WorldCover agree' : 'Google Dynamic World'],
    p.meta?.embedding_year ? ['Extra data', `Google satellite embeddings, ${p.meta.embedding_year}`] : false,
    p.meta?.sample_count != null && ['Sample points', p.meta.sample_count.toLocaleString()],
    p.meta?.corrections_used ? ['Your corrections', `${p.meta.corrections_used}, ${p.meta.corrections_matched ?? 0} now match`] : false,
    p.meta?.validation_accuracy != null && ['Agreement on points kept aside', `${Math.round(p.meta.validation_accuracy)}% of ${p.meta.validation_samples}`],
    p.meta?.scale_m != null && ['Measured at', `${p.meta.scale_m} m per pixel`],
    p.coords.length > 0 && ['North, south', `${Math.max(...lats).toFixed(4)}°, ${Math.min(...lats).toFixed(4)}°`],
    p.coords.length > 0 && ['East, west', `${Math.max(...lngs).toFixed(4)}°, ${Math.min(...lngs).toFixed(4)}°`],
    ['Coordinate system', 'WGS 84 (EPSG:4326)'],
    p.processingTime !== null && ['Time to run', `${p.processingTime} s`],
  ].filter(Boolean) as [string, React.ReactNode][];

  return (
    <div className="gc-dialog-scroll report" id="report">
      <div className="report-inner">
        <div>
          <h3 className="report-title">{p.areaName}</h3>
          <p className="panel-text !mt-0.5">{p.period}, {p.sensorLabel}</p>
        </div>
        <DashboardCharts
          statistics={p.statistics}
          totalArea={p.totalAreaHa}
          waterDynamicsData={p.waterDynamicsData}
          terrainData={p.terrainData}
          spectralData={p.spectralData}
          onSelectLayer={p.onSelectLayer}
        />
        {p.climateData && (
          <ClimateContextCard data={p.climateData} loading={p.loadingClimate} onAnalyzeClimate={p.onClimate} activeClimateOverlay={p.climateOverlay} onToggleClimateOverlay={p.onClimateOverlay} />
        )}
        <section className="print:hidden">
          <h4 className="report-heading">Add to this report</h4>
          <ExtraList items={p.extras} />
        </section>
        <section>
          <h4 className="report-heading">How this was made</h4>
          <dl className="report-meta">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </section>
      </div>
    </div>
  );
}
