'use client';

import React, { useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine
} from 'recharts';
import { X, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { DraggableContainer } from './DraggableContainer';

export interface TimelineDataPoint {
  period: string;
  start_date: string;
  end_date: string;
  ndvi: number | null;
  mndwi: number | null;
  nbr: number | null;
  ndbi: number | null;
  has_data: boolean;
  interpolated?: boolean;
}

export interface DisturbanceEvent {
  period: string;
  date: string;
  type: string;
  severity: 'High' | 'Moderate' | 'Positive';
  badge_color: string;
  delta: number;
  primary_index: string;
  description: string;
}

export interface PixelTimelineData {
  coordinates: {
    lat: number;
    lng: number;
  };
  timeframe: {
    start_year: number;
    end_year: number;
    interval: string;
    total_intervals: number;
  };
  points: TimelineDataPoint[];
  disturbances: DisturbanceEvent[];
  trajectory: {
    trend: string;
    badge: string;
    badge_color: string;
    slope: number;
    net_change_ndvi: number;
    baseline_ndvi: number;
    latest_ndvi: number;
    disturbance_count: number;
  };
  summary: string;
}

interface PixelTimelinePanelProps {
  data: PixelTimelineData | null;
  loading?: boolean;
  onClose: () => void;
}

export function PixelTimelinePanel({
  data,
  loading = false,
  onClose,
}: PixelTimelinePanelProps) {
  const [visibleIndices, setVisibleIndices] = useState({
    ndvi: true,
    mndwi: true,
    nbr: true,
    ndbi: false,
  });

  // Map of periods that have disturbances for reference line & tooltip lookup
  const disturbanceMap = React.useMemo(() => {
    const map = new Map<string, DisturbanceEvent>();
    if (data?.disturbances) {
      data.disturbances.forEach((d) => map.set(d.period, d));
    }
    return map;
  }, [data?.disturbances]);

  if (!data && !loading) return null;

  const toggleIndex = (key: keyof typeof visibleIndices) => {
    setVisibleIndices((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExportCSV = () => {
    if (!data) return;
    const headers = 'Period,Start_Date,End_Date,NDVI,MNDWI,NBR,NDBI,Interpolated\n';
    const rows = data.points
      .map(
        (p) =>
          `${p.period},${p.start_date},${p.end_date},${p.ndvi ?? ''},${p.mndwi ?? ''},${p.nbr ?? ''},${p.ndbi ?? ''},${p.interpolated ? 'true' : 'false'}`
      )
      .join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pixel-timeline-${data.coordinates.lat.toFixed(4)}_${data.coordinates.lng.toFixed(4)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <DraggableContainer
      defaultPosition={{ x: 14, y: 'var(--map-top)' }}
      className="map-panel w-[540px] bg-[#FFFFFF] border border-[#D9DDD8] shadow-xl rounded text-[#16201B] z-[1200] select-none"
    >
      {/* Header / Drag handle */}
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#F4F5F3] border-b border-[#D9DDD8] cursor-move">
        <div className="flex items-center gap-2">
          <div>
            <div className="text-xs font-semibold flex items-center gap-2 text-[#16201B]">
              <span>Pixel history</span>
              <span className="text-[11.5px] px-1.5 py-0.5 rounded bg-[#FFFFFF] text-[#5E6963] border border-[#D9DDD8] font-mono">
                5-Year S2 Series
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {data && (
            <button
              onClick={handleExportCSV}
              title="Export 5-Year Time Series as CSV"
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
          <div className="flex flex-col items-center justify-center py-12 space-y-2.5">
            <div className="w-7 h-7 border-2 border-[#1E5A43] border-t-transparent rounded-full animate-spin" />
            <div className="text-xs font-medium text-[#16201B]">Reading five years of images…</div>
            <div className="text-[11.5px] text-[#5E6963]">This can take up to a minute</div>
          </div>
        )}

        {!loading && data && (
          <>
            {/* Top Coordinate & Trajectory Badge */}
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2.5 rounded flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-[11.5px] text-[#5E6963] font-semibold flex items-center gap-1">
                  <span>Location</span>
                </div>
                <div className="text-xs font-mono font-bold text-[#16201B]">
                  {data.coordinates.lat.toFixed(5)}° N, {data.coordinates.lng.toFixed(5)}° E
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11.5px] text-[#5E6963] font-semibold">
                  5-Year Trajectory
                </div>
                <div
                  className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded mt-0.5"
                  style={{
                    backgroundColor: `${data.trajectory.badge_color}18`,
                    color: data.trajectory.badge_color,
                    border: `1px solid ${data.trajectory.badge_color}40`,
                  }}
                >
                  <span>{data.trajectory.badge}</span>
                </div>
              </div>
            </div>

            {/* Quick KPI Stats Row */}
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
                <div className="text-[11.5px] text-[#5E6963] font-semibold flex items-center gap-1">
                  <span>NDVI change</span>
                </div>
                <div
                  className="text-xs font-mono font-bold mt-0.5"
                  style={{
                    color:
                      data.trajectory.net_change_ndvi > 0.05
                        ? '#4C6B59'
                        : data.trajectory.net_change_ndvi < -0.05
                        ? '#A84E42'
                        : '#16201B',
                  }}
                >
                  {data.trajectory.net_change_ndvi > 0 ? '+' : ''}
                  {data.trajectory.net_change_ndvi.toFixed(2)}
                </div>
                <div className="text-[8.5px] text-[#5E6963]">
                  {data.trajectory.baseline_ndvi.toFixed(2)} → {data.trajectory.latest_ndvi.toFixed(2)}
                </div>
              </div>

              <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
                <div className="text-[11.5px] text-[#5E6963] font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-2.5 h-2.5 text-[#8F6A1C]" />
                  <span>Sudden drops</span>
                </div>
                <div
                  className="text-xs font-mono font-bold mt-0.5"
                  style={{
                    color: data.trajectory.disturbance_count > 0 ? '#A84E42' : '#4C6B59',
                  }}
                >
                  {data.trajectory.disturbance_count} event
                  {data.trajectory.disturbance_count === 1 ? '' : 's'}
                </div>
                <div className="text-[8.5px] text-[#5E6963]">Found from the index values</div>
              </div>

              <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
                <div className="text-[11.5px] text-[#5E6963] font-semibold flex items-center gap-1">
                  <span>Period</span>
                </div>
                <div className="text-xs font-mono font-bold text-[#16201B] mt-0.5">
                  {data.timeframe.start_year} to {data.timeframe.end_year}
                </div>
                <div className="text-[8.5px] text-[#5E6963]">
                  {data.points.length} Seasonal Composites
                </div>
              </div>
            </div>

            {/* Time-Series Chart Box */}
            <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-2.5 rounded">
              <div className="flex items-center justify-between mb-2">
                <div className="text-[11.5px] font-semibold text-[#16201B] flex items-center gap-1.5">
                  <span>Indices over time</span>
                </div>

                {/* Index Toggle Pills */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => toggleIndex('ndvi')}
                    className={`px-1.5 py-0.5 rounded text-[11.5px] font-semibold transition-all cursor-pointer ${
                      visibleIndices.ndvi
                        ? 'bg-[#E6EFE9] text-[#4C6B59] border border-[#4C6B59]'
                        : 'bg-[#E9ECE8] text-[#5E6963] border border-[#D9DDD8]'
                    }`}
                  >
                    NDVI
                  </button>
                  <button
                    onClick={() => toggleIndex('mndwi')}
                    className={`px-1.5 py-0.5 rounded text-[11.5px] font-semibold transition-all cursor-pointer ${
                      visibleIndices.mndwi
                        ? 'bg-[#DDE9EB] text-[#33606E] border border-[#33606E]'
                        : 'bg-[#E9ECE8] text-[#5E6963] border border-[#D9DDD8]'
                    }`}
                  >
                    MNDWI
                  </button>
                  <button
                    onClick={() => toggleIndex('nbr')}
                    className={`px-1.5 py-0.5 rounded text-[11.5px] font-semibold transition-all cursor-pointer ${
                      visibleIndices.nbr
                        ? 'bg-[#F5EEDB] text-[#8F6A1C] border border-[#8F6A1C]'
                        : 'bg-[#E9ECE8] text-[#5E6963] border border-[#D9DDD8]'
                    }`}
                  >
                    NBR
                  </button>
                  <button
                    onClick={() => toggleIndex('ndbi')}
                    className={`px-1.5 py-0.5 rounded text-[11.5px] font-semibold transition-all cursor-pointer ${
                      visibleIndices.ndbi
                        ? 'bg-[#E3EEE8] text-[#1E5A43] border border-[#1E5A43]'
                        : 'bg-[#E9ECE8] text-[#5E6963] border border-[#D9DDD8]'
                    }`}
                  >
                    NDBI
                  </button>
                </div>
              </div>

              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.points}
                    margin={{ top: 8, right: 12, left: -22, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" vertical={false} />
                    <XAxis
                      dataKey="period"
                      stroke="#B4BBB5"
                      fontSize={9}
                      tickLine={false}
                      tick={{ fill: '#5E6963' }}
                      interval={Math.ceil(data.points.length / 8)}
                    />
                    <YAxis
                      stroke="#B4BBB5"
                      fontSize={9}
                      tickLine={false}
                      tick={{ fill: '#5E6963' }}
                      domain={[-0.8, 1.0]}
                      ticks={[-0.6, -0.2, 0.2, 0.6, 1.0]}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0]?.payload as TimelineDataPoint;
                        const dist = disturbanceMap.get(pt.period);

                        return (
                          <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-2.5 rounded shadow-xl text-xs space-y-1.5 max-w-[240px] text-[#16201B]">
                            <div className="flex items-center justify-between border-b border-[#D9DDD8] pb-1">
                              <span className="font-bold text-[#16201B] font-mono">{pt.period}</span>
                              <span className="text-[11.5px] text-[#5E6963]">{pt.start_date}</span>
                            </div>

                            <div className="space-y-1">
                              {visibleIndices.ndvi && (
                                <div className="flex justify-between items-center text-[11.5px]">
                                  <span className="text-[#4C6B59] font-medium">NDVI:</span>
                                  <span className="font-mono font-bold text-[#16201B]">
                                    {pt.ndvi !== null ? pt.ndvi.toFixed(3) : 'N/A'}
                                  </span>
                                </div>
                              )}
                              {visibleIndices.mndwi && (
                                <div className="flex justify-between items-center text-[11.5px]">
                                  <span className="text-[#33606E] font-medium">MNDWI:</span>
                                  <span className="font-mono font-bold text-[#16201B]">
                                    {pt.mndwi !== null ? pt.mndwi.toFixed(3) : 'N/A'}
                                  </span>
                                </div>
                              )}
                              {visibleIndices.nbr && (
                                <div className="flex justify-between items-center text-[11.5px]">
                                  <span className="text-[#8F6A1C] font-medium">NBR:</span>
                                  <span className="font-mono font-bold text-[#16201B]">
                                    {pt.nbr !== null ? pt.nbr.toFixed(3) : 'N/A'}
                                  </span>
                                </div>
                              )}
                              {visibleIndices.ndbi && (
                                <div className="flex justify-between items-center text-[11.5px]">
                                  <span className="text-[#1E5A43] font-medium">NDBI:</span>
                                  <span className="font-mono font-bold text-[#16201B]">
                                    {pt.ndbi !== null ? pt.ndbi.toFixed(3) : 'N/A'}
                                  </span>
                                </div>
                              )}
                            </div>

                            {dist && (
                              <div
                                className="text-[11.5px] p-1.5 rounded mt-1.5 border"
                                style={{
                                  backgroundColor: `${dist.badge_color}18`,
                                  borderColor: `${dist.badge_color}40`,
                                  color: dist.badge_color,
                                }}
                              >
                                <div className="font-bold flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>{dist.type}</span>
                                </div>
                                <div className="text-[8.5px] text-[#3D4741] mt-0.5">
                                  Δ: {dist.delta > 0 ? '+' : ''}{dist.delta.toFixed(2)} ({dist.severity} Impact)
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />

                    {/* Reference lines for detected disturbances */}
                    {data.disturbances.map((dist, idx) => (
                      <ReferenceLine
                        key={idx}
                        x={dist.period}
                        stroke={dist.badge_color}
                        strokeDasharray="3 3"
                        strokeWidth={1.5}
                      />
                    ))}

                    {visibleIndices.ndvi && (
                      <Line
                        type="monotone"
                        dataKey="ndvi"
                        stroke="#4C6B59"
                        strokeWidth={2}
                        dot={{ r: 2.5, fill: '#4C6B59' }}
                        activeDot={{ r: 5, fill: '#4C6B59' }}
                        name="NDVI"
                      />
                    )}
                    {visibleIndices.mndwi && (
                      <Line
                        type="monotone"
                        dataKey="mndwi"
                        stroke="#33606E"
                        strokeWidth={2}
                        dot={{ r: 2, fill: '#33606E' }}
                        activeDot={{ r: 4, fill: '#33606E' }}
                        name="MNDWI"
                      />
                    )}
                    {visibleIndices.nbr && (
                      <Line
                        type="monotone"
                        dataKey="nbr"
                        stroke="#8F6A1C"
                        strokeWidth={2}
                        dot={{ r: 2, fill: '#8F6A1C' }}
                        activeDot={{ r: 4, fill: '#8F6A1C' }}
                        name="NBR"
                      />
                    )}
                    {visibleIndices.ndbi && (
                      <Line
                        type="monotone"
                        dataKey="ndbi"
                        stroke="#1E5A43"
                        strokeWidth={1.5}
                        dot={{ r: 2, fill: '#1E5A43', stroke: '#FFFFFF', strokeWidth: 1 }}
                        activeDot={{ r: 4.5, fill: '#1E5A43', stroke: '#FFFFFF', strokeWidth: 2 }}
                        name="NDBI (Built)"
                        connectNulls
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Chart Legend Footer */}
              <div className="flex items-center justify-between pt-1 border-t border-[#D9DDD8] text-[11.5px]">
                <div className="flex items-center gap-3 text-[#5E6963]">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-0.5 bg-[#4C6B59] inline-block" /> NDVI
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-0.5 bg-[#33606E] inline-block" /> NDWI
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-0.5 bg-[#8F6A1C] inline-block" /> NBR
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-0.5 bg-[#1E5A43] inline-block" /> NDBI
                  </span>
                </div>
                <div className="text-[#5E6963] font-mono">One value per quarter</div>
              </div>
            </div>

            {/* Disturbance Events Feed */}
            <div className="space-y-1.5">
              <div className="text-[11.5px] font-semibold text-[#5E6963] flex items-center justify-between">
                <span>Sudden changes</span>
                <span>{data.disturbances.length} Detected</span>
              </div>

              {data.disturbances.length === 0 ? (
                <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2.5 rounded flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#4C6B59] shrink-0" />
                  <div className="text-[11.5px] text-[#3D4741] leading-relaxed">
                    No abrupt land cover disturbances detected over the 5-year observation span. Canopy and surface index variations remain within baseline seasonal equilibrium.
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {data.disturbances.map((event, idx) => (
                    <div
                      key={idx}
                      className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded hover:border-[#B4BBB5] transition-colors"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="text-[11.5px] font-bold px-1.5 py-0.5 rounded font-mono"
                            style={{
                              backgroundColor: `${event.badge_color}18`,
                              color: event.badge_color,
                              border: `1px solid ${event.badge_color}40`,
                            }}
                          >
                            {event.period}
                          </span>
                          <span className="text-xs font-semibold text-[#16201B]">
                            {event.type}
                          </span>
                        </div>
                        <span
                          className="text-[11.5px] font-bold px-1.5 py-0.2 rounded"
                          style={{
                            color: event.badge_color,
                          }}
                        >
                          {event.severity} Impact
                        </span>
                      </div>
                      <div className="text-[11.5px] text-[#3D4741] leading-relaxed">
                        {event.description}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Trajectory Summary Note */}
            <div className="text-[11.5px] text-[#5E6963] bg-[#F4F5F3] p-2 rounded border border-[#D9DDD8] leading-relaxed">
              {data.summary}
            </div>
          </>
        )}
      </div>
    </DraggableContainer>
  );
}
