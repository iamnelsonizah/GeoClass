'use client';

import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  CartesianGrid
} from 'recharts';
import { X, Loader2 } from 'lucide-react';
import { DraggableContainer } from './DraggableContainer';

export interface ChangeDetectionData {
  status: string;
  index_used: string;
  timeframe: {
    start_year: number;
    end_year: number;
    years_evaluated: number[];
  };
  sensitivity: string;
  magnitude_threshold: number;
  total_aoi_ha: number;
  total_disturbed_ha: number;
  disturbed_percentage: number;
  recovered_ha: number;
  net_loss_ha: number;
  annual_breakdown: Record<string, {
    year: number;
    disturbed_ha: number;
    percentage_of_aoi: number;
  }>;
  tile_urls: {
    onset_year?: string;
    magnitude?: string;
  };
  color_ramp: Record<string, string>;
}

interface ChangeDetectionPanelProps {
  data: ChangeDetectionData | null;
  loading: boolean;
  onClose: () => void;
  onAnalyze: (indexName: string, sensitivity: string, startYear: number, endYear: number) => void;
  onSelectLayer?: (layerKey: 'change_year' | 'change_magnitude') => void;
  activeLayer?: string;
}

export function ChangeDetectionPanel({
  data,
  loading,
  onClose,
  onAnalyze,
  onSelectLayer,
  activeLayer,
}: ChangeDetectionPanelProps) {
  const [selectedIndex, setSelectedIndex] = React.useState<'nbr' | 'ndvi' | 'ndbi'>('nbr');
  const [selectedSensitivity, setSelectedSensitivity] = React.useState<'low' | 'moderate' | 'high'>('moderate');
  const [startYear, setStartYear] = React.useState<number>(2020);
  const [endYear, setEndYear] = React.useState<number>(2024);

  // Format chart data from annual_breakdown
  const chartData = data
    ? Object.values(data.annual_breakdown).map((entry) => ({
        year: entry.year.toString(),
        disturbed_ha: entry.disturbed_ha,
        percentage: entry.percentage_of_aoi,
        color: data.color_ramp[entry.year.toString()] || '#E49635',
      }))
    : [];

  return (
    <DraggableContainer
      defaultPosition={{ x: 14, y: 'var(--map-top)' }}
      className="map-panel w-[360px] sm:w-[440px] bg-[#FFFFFF] border border-[#D9DDD8] rounded shadow-xl z-[45] font-sans text-[#16201B]"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-[#F4F5F3] border-b border-[#D9DDD8] cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[#16201B] flex items-center gap-1.5">
              <span>Vegetation loss over the years</span>
              <span className="text-[11.5px] font-mono px-1.5 py-0.5 rounded bg-[#FFFFFF] text-[#1E5A43] border border-[#D9DDD8]">
                LandTrendr
              </span>
            </h3>
            <p className="text-[11.5px] text-[#5E6963]">LandTrendr on Landsat images</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded text-[#5E6963] hover:text-[#16201B] hover:bg-[#E9ECE8] transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4 max-h-[calc(82vh-50px)] overflow-y-auto">
        {/* Controls Bar */}
        <div className="space-y-2.5 p-3 rounded bg-[#F4F5F3] border border-[#D9DDD8]">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11.5px] font-medium text-[#5E6963] mb-1 block">Look for</label>
              <select
                value={selectedIndex}
                onChange={(e) => setSelectedIndex(e.target.value as any)}
                className="w-full text-xs px-2.5 py-1.5 rounded bg-[#FFFFFF] border border-[#D9DDD8] text-[#16201B] focus:outline-none focus:border-[#1E5A43]"
              >
                <option value="nbr">Canopy loss and fire (NBR)</option>
                <option value="ndvi">Vegetation decline (NDVI)</option>
                <option value="ndbi">Urban growth (NDBI)</option>
              </select>
            </div>
            <div>
              <label className="text-[11.5px] font-medium text-[#5E6963] mb-1 block">Sensitivity</label>
              <select
                value={selectedSensitivity}
                onChange={(e) => setSelectedSensitivity(e.target.value as any)}
                className="w-full text-xs px-2.5 py-1.5 rounded bg-[#FFFFFF] border border-[#D9DDD8] text-[#16201B] focus:outline-none focus:border-[#1E5A43]"
              >
                <option value="low">Low, large events only</option>
                <option value="moderate">Medium</option>
                <option value="high">High, small changes too</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11.5px] font-medium text-[#5E6963] mb-1 block">From</label>
              <select
                value={startYear}
                onChange={(e) => setStartYear(parseInt(e.target.value))}
                className="w-full text-xs px-2.5 py-1.5 rounded bg-[#FFFFFF] border border-[#D9DDD8] text-[#16201B] focus:outline-none focus:border-[#1E5A43]"
              >
                {[2018, 2019, 2020, 2021].map((yr) => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11.5px] font-medium text-[#5E6963] mb-1 block">To</label>
              <select
                value={endYear}
                onChange={(e) => setEndYear(parseInt(e.target.value))}
                className="w-full text-xs px-2.5 py-1.5 rounded bg-[#FFFFFF] border border-[#D9DDD8] text-[#16201B] focus:outline-none focus:border-[#1E5A43]"
              >
                {[2022, 2023, 2024, 2025].map((yr) => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onAnalyze(selectedIndex, selectedSensitivity, startYear, endYear)}
            disabled={loading}
            className="w-full mt-1 py-2 px-3 rounded bg-[#1E5A43] hover:bg-[#174A37] text-white text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 shadow-sm"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Working through each year…</span>
              </>
            ) : (
              <>
                <span>Find changes</span>
              </>
            )}
          </button>
        </div>

        {/* Results Overview */}
        {data && (
          <>
            {/* Metric KPI Cards */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded bg-[#F4F5F3] border border-[#D9DDD8]">
                <div className="text-[11.5px] text-[#5E6963]">Changed</div>
                <div className="text-sm font-semibold text-[#A84E42] mt-0.5 font-mono">
                  {data.total_disturbed_ha} ha
                </div>
                <div className="text-[11.5px] text-[#5E6963] font-mono mt-0.5">
                  {data.disturbed_percentage}% of AOI
                </div>
              </div>

              <div className="p-2.5 rounded bg-[#F4F5F3] border border-[#D9DDD8]">
                <div className="text-[11.5px] text-[#5E6963]">Back to start level</div>
                <div className="text-sm font-semibold text-[#4C6B59] mt-0.5 font-mono">
                  {data.recovered_ha} ha
                </div>
                <div className="text-[11.5px] text-[#5E6963] font-mono mt-0.5">
                  Recovery post-loss
                </div>
              </div>

              <div className="p-2.5 rounded bg-[#F4F5F3] border border-[#D9DDD8]">
                <div className="text-[11.5px] text-[#5E6963]">Still changed</div>
                <div className="text-sm font-semibold text-[#8F6A1C] mt-0.5 font-mono">
                  {data.net_loss_ha} ha
                </div>
                <div className="text-[11.5px] text-[#5E6963] font-mono mt-0.5">
                  Net balance
                </div>
              </div>
            </div>

            {/* Annual Disturbance Bar Chart */}
            <div className="p-3 rounded bg-[#FFFFFF] border border-[#D9DDD8]">
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-semibold text-[#16201B] flex items-center gap-1.5">
                  <span>Change by year, ha</span>
                </div>
                <span className="text-[11.5px] text-[#5E6963] font-mono">
                  {data.timeframe.start_year}-{data.timeframe.end_year}
                </span>
              </div>

              <div className="h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" vertical={false} />
                    <XAxis 
                      dataKey="year" 
                      tick={{ fill: '#5E6963', fontSize: 10 }} 
                      axisLine={{ stroke: '#B4BBB5' }}
                      tickLine={{ stroke: '#B4BBB5' }}
                    />
                    <YAxis 
                      tick={{ fill: '#5E6963', fontSize: 9 }} 
                      axisLine={{ stroke: '#B4BBB5' }}
                      tickLine={{ stroke: '#B4BBB5' }}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const item = payload[0].payload;
                          return (
                            <div className="p-2 rounded bg-[#FFFFFF] border border-[#D9DDD8] text-xs shadow-md font-mono text-[#16201B]">
                              <div className="text-[#16201B] font-semibold">{item.year} Disturbance</div>
                              <div className="text-[#A84E42] mt-0.5">{item.disturbed_ha} hectares</div>
                              <div className="text-[#5E6963] text-[11.5px]">{item.percentage}% of AOI</div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar dataKey="disturbed_ha" radius={[3, 3, 0, 0]}>
                      {chartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* LandTrendr Onset Year Color Ramp Legend */}
            <div className="p-3 rounded bg-[#F4F5F3] border border-[#D9DDD8]">
              <div className="text-xs font-semibold text-[#16201B] mb-2 flex items-center justify-between">
                <span>Year of change</span>
                <span className="text-[11.5px] text-[#5E6963] font-mono">Year each pixel first changed</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {Object.entries(data.color_ramp).map(([year, hex]) => (
                  <div key={year} className="flex items-center gap-1.5 text-xs p-1 rounded bg-[#FFFFFF] border border-[#D9DDD8]">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: hex }} />
                    <span className="text-[#16201B] font-mono text-[11px]">{year}</span>
                    <span className="text-[#5E6963] text-[11.5px] ml-auto font-mono">
                      {data.annual_breakdown[year]?.disturbed_ha || 0} ha
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Quick Layer Switchers */}
            {onSelectLayer && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onSelectLayer('change_year')}
                  className={`py-2 px-2.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer border ${
                    activeLayer === 'change_year'
                      ? 'bg-[#1E5A43] text-white border-[#174A37] shadow-sm'
                      : 'bg-[#F4F5F3] text-[#3D4741] hover:text-[#16201B] border-[#D9DDD8] hover:bg-[#E9ECE8]'
                  }`}
                >
                  <span>Show year</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectLayer('change_magnitude')}
                  className={`py-2 px-2.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer border ${
                    activeLayer === 'change_magnitude'
                      ? 'bg-[#1E5A43] text-white border-[#174A37] shadow-sm'
                      : 'bg-[#F4F5F3] text-[#3D4741] hover:text-[#16201B] border-[#D9DDD8] hover:bg-[#E9ECE8]'
                  }`}
                >
                  <span>Show severity</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </DraggableContainer>
  );
}
