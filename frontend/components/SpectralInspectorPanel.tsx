'use client';

import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine
} from 'recharts';
import { X, Download } from 'lucide-react';
import { DraggableContainer } from './DraggableContainer';

export interface SpectralBandPoint {
  band: string;
  name: string;
  center_nm: number;
  reflectance: number;
  color: string;
  desc: string;
}

export interface SpectralPixelData {
  coordinate: {
    lat: number;
    lng: number;
  };
  profile: {
    signature: string;
    type: string;
    badge_color: string;
    description: string;
  };
  curve: SpectralBandPoint[];
  indices: {
    ndvi: number;
    ndbi: number;
    mndwi: number;
    nbr: number;
    ndre: number;
    bsi: number;
  };
  bands: Record<string, number>;
}

interface SpectralInspectorPanelProps {
  data: SpectralPixelData | null;
  loading?: boolean;
  onClose: () => void;
}

export function SpectralInspectorPanel({
  data,
  loading = false,
  onClose,
}: SpectralInspectorPanelProps) {
  if (!data && !loading) return null;

  const handleExportCSV = () => {
    if (!data) return;
    const headers = 'Band,Name,Wavelength_nm,Reflectance,Description\n';
    const rows = data.curve
      .map((p) => `${p.band},${p.name},${p.center_nm},${p.reflectance},"${p.desc}"`)
      .join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spectral-curve-${data.coordinate.lat.toFixed(4)}_${data.coordinate.lng.toFixed(4)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const indexCards = data
    ? [
        {
          key: 'NDVI',
          name: 'Normalized Difference Veg',
          val: data.indices.ndvi,
          color: data.indices.ndvi > 0.4 ? '#4C6B59' : '#8A938D',
          note: 'Vegetation',
        },
        {
          key: 'NDBI',
          name: 'Built-Up Index',
          val: data.indices.ndbi,
          color: data.indices.ndbi > 0.0 ? '#1E5A43' : '#8A938D',
          note: 'Built-up',
        },
        {
          key: 'MNDWI',
          name: 'Mod Water Index',
          val: data.indices.mndwi,
          color: data.indices.mndwi > 0.0 ? '#33606E' : '#8A938D',
          note: 'Water',
        },
        {
          key: 'NBR',
          name: 'Burn Ratio',
          val: data.indices.nbr,
          color: data.indices.nbr < 0.0 ? '#A84E42' : '#4C6B59',
          note: 'Burn',
        },
        {
          key: 'NDRE',
          name: 'Red Edge NDVI',
          val: data.indices.ndre,
          color: data.indices.ndre > 0.2 ? '#4C6B59' : '#8A938D',
          note: 'Canopy',
        },
        {
          key: 'BSI',
          name: 'Bare Soil Index',
          val: data.indices.bsi,
          color: data.indices.bsi > 0.0 ? '#174A37' : '#8A938D',
          note: 'Bare soil',
        },
      ]
    : [];

  return (
    <DraggableContainer
      defaultPosition={{ x: 14, y: 'var(--map-top)' }}
      className="map-panel w-[490px] bg-[#FFFFFF] border border-[#D9DDD8] shadow-xl rounded text-[#16201B] z-[1200] select-none"
    >
      {/* Header / Drag handle */}
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#F4F5F3] border-b border-[#D9DDD8] cursor-move">
        <div className="flex items-center gap-2">
          <div>
            <div className="text-xs font-semibold flex items-center gap-2 text-[#16201B]">
              <span>Pixel spectrum</span>
              <span className="text-[11.5px] px-1.5 py-0.5 rounded bg-[#FFFFFF] text-[#5E6963] border border-[#D9DDD8] font-mono">
                Sentinel-2
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {data && (
            <button
              onClick={handleExportCSV}
              title="Export Spectral Curve as CSV"
              className="p-1 hover:bg-[#E9ECE8] rounded text-[#5E6963] hover:text-[#16201B] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1 hover:bg-[#E9ECE8] rounded text-[#5E6963] hover:text-[#16201B] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Content Area */}
      <div className="p-3.5 space-y-3 max-h-[calc(82vh-50px)] overflow-y-auto">
        {loading && (
          <div className="flex flex-col items-center justify-center py-10 space-y-2">
            <div className="w-6 h-6 border-2 border-[#1E5A43] border-t-transparent rounded-full animate-spin" />
            <div className="text-xs text-[#5E6963]">Sampling 10-band spectral profile...</div>
          </div>
        )}

        {!loading && data && (
          <>
            {/* Coordinate & Signature Classification Bar */}
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2.5 rounded flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-[11.5px] text-[#5E6963] font-semibold flex items-center gap-1">
                  <span>Location</span>
                </div>
                <div className="text-xs font-mono font-bold text-[#16201B]">
                  {data.coordinate.lat.toFixed(5)}° N, {data.coordinate.lng.toFixed(5)}° E
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11.5px] text-[#5E6963] font-semibold">
                  Looks like
                </div>
                <div
                  className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded mt-0.5"
                  style={{
                    backgroundColor: `${data.profile.badge_color}18`,
                    color: data.profile.badge_color,
                    border: `1px solid ${data.profile.badge_color}40`,
                  }}
                >
                  <span>{data.profile.signature}</span>
                </div>
              </div>
            </div>

            {/* Signature Description */}
            <div className="text-[11.5px] text-[#3D4741] bg-[#F4F5F3]/70 px-2.5 py-1.5 rounded border border-[#D9DDD8] leading-relaxed">
              {data.profile.description}
            </div>

            {/* Spectral Reflectance Curve Chart */}
            <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-2.5 rounded">
              <div className="flex items-center justify-between mb-1.5">
                <div className="text-[11.5px] font-semibold text-[#16201B] flex items-center gap-1.5">
                  <span>Reflectance by band</span>
                </div>
                <div className="text-[11.5px] text-[#5E6963] font-mono">490nm to 2190nm</div>
              </div>

              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={data.curve}
                    margin={{ top: 8, right: 12, left: -22, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" />
                    <XAxis
                      dataKey="center_nm"
                      stroke="#B4BBB5"
                      tick={{ fontSize: 9, fill: '#5E6963' }}
                      tickFormatter={(v) => `${v}nm`}
                    />
                    <YAxis
                      stroke="#B4BBB5"
                      domain={[0, (dataMax: number) => Math.max(0.4, Math.ceil(dataMax * 12) / 10)]}
                      tick={{ fontSize: 9, fill: '#5E6963' }}
                      tickFormatter={(v) => v.toFixed(2)}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const pt: SpectralBandPoint = payload[0].payload;
                          return (
                            <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-2 rounded shadow-md text-xs space-y-1 text-[#16201B]">
                              <div className="font-bold flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: pt.color }}
                                />
                                <span className="text-[#16201B]">
                                  {pt.band} ({pt.name}) • {pt.center_nm} nm
                                </span>
                              </div>
                              <div className="text-[#3D4741] font-mono">
                                Reflectance: <span className="font-bold text-[#16201B]">{(pt.reflectance * 100).toFixed(2)}%</span> ({pt.reflectance.toFixed(4)})
                              </div>
                              <div className="text-[11.5px] text-[#5E6963] max-w-56">{pt.desc}</div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <ReferenceLine y={0.0} stroke="#D9DDD8" />
                    <Line
                      type="monotone"
                      dataKey="reflectance"
                      stroke="#33606E"
                      strokeWidth={2}
                      dot={{
                        r: 3.5,
                        fill: '#33606E',
                        stroke: '#FFFFFF',
                        strokeWidth: 1.5,
                      }}
                      activeDot={{
                        r: 5,
                        fill: '#1E5A43',
                        stroke: '#FFFFFF',
                        strokeWidth: 2,
                      }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 6 Diagnostic Indices Grid */}
            <div>
              <div className="text-[11.5px] font-semibold text-[#5E6963] mb-1.5">
                Indices
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {indexCards.map((c) => (
                  <div
                    key={c.key}
                    className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded hover:border-[#B4BBB5] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-bold text-[#16201B]">{c.key}</span>
                      <span className="text-[11.5px] text-[#5E6963] font-mono">{c.note}</span>
                    </div>
                    <div
                      className="text-sm font-bold font-mono mt-0.5 tabular-nums"
                      style={{ color: c.color }}
                    >
                      {c.val > 0 ? `+${c.val.toFixed(4)}` : c.val.toFixed(4)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Click instruction note */}
            <div className="text-[11.5px] text-[#5E6963] flex items-center justify-between pt-1">
              <span>Click anywhere on the map to inspect another pixel.</span>
              <span className="font-mono">10 m pixel</span>
            </div>
          </>
        )}
      </div>
    </DraggableContainer>
  );
}
