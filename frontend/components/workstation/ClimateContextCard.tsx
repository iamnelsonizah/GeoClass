'use client';

import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';

export interface ClimateContextData {
  mean_temperature_c: number;
  total_precipitation_mm: number;
  mean_soil_moisture: number;
  climate_classification: string;
  aridity_index: number;
  temperature_tile_url?: string;
  precipitation_tile_url?: string;
  soil_moisture_tile_url?: string;
  monthly_time_series: Array<{
    month: string;
    temp_c: number | null;
    precip_mm: number | null;
    soil_moisture: number | null;
  }>;
}

interface ClimateContextCardProps {
  data: ClimateContextData | null;
  loading: boolean;
  onAnalyzeClimate: () => void;
  activeClimateOverlay: 'temp' | 'precip' | 'soil' | null;
  onToggleClimateOverlay: (overlay: 'temp' | 'precip' | 'soil' | null) => void;
}

export default function ClimateContextCard({
  data,
  loading,
  onAnalyzeClimate,
  activeClimateOverlay,
  onToggleClimateOverlay,
}: ClimateContextCardProps) {
  if (!data) {
    return (
      <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-4 rounded space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-bold text-[#16201B] ">
              Climate context
            </h4>
          </div>
          <button
            onClick={onAnalyzeClimate}
            disabled={loading}
            className="gc-btn gc-btn-sm flex-shrink-0"
          >
            {loading ? 'Loading…' : 'Get climate data'}
          </button>
        </div>
        <p className="text-[11.5px] text-[#5E6963]">
          Monthly temperature, rainfall and soil moisture for this area, from the ERA5-Land reanalysis.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-4 rounded space-y-4 shadow-xs">
      {/* Header */}
      <div className="flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-2 border-b border-[#D9DDD8] pb-2.5">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#16201B] ">
              ECMWF ERA5-Land Reanalysis
            </span>
            <span className="text-[11.5px] px-1.5 py-0.5 rounded bg-[#E6EFE9] text-[#4C6B59] border border-[#4C6B59]/40 font-mono">
              {data.climate_classification} (De Martonne {data.aridity_index})
            </span>
          </div>
          <p className="text-[11.5px] text-[#5E6963] mt-0.5">
            Atmospheric & hydrologic reanalysis context over the observation timeframe.
          </p>
        </div>

        {/* Map Layer Overlay Selector */}
        <div className="flex items-center gap-1.5 text-[11px] font-mono">
          <span className="text-[#5E6963] text-[11.5px] font-bold mr-1">Overlay:</span>
          <button
            onClick={() => onToggleClimateOverlay(activeClimateOverlay === 'temp' ? null : 'temp')}
            className={`px-2 py-0.5 rounded border transition-colors ${
              activeClimateOverlay === 'temp'
                ? 'bg-[#EF4444] text-white border-[#EF4444]'
                : 'bg-[#FFFFFF] text-[#5E6963] border-[#D9DDD8] hover:bg-[#F4F5F3]'
            }`}
          >
            Temp Heatmap
          </button>
          <button
            onClick={() => onToggleClimateOverlay(activeClimateOverlay === 'precip' ? null : 'precip')}
            className={`px-2 py-0.5 rounded border transition-colors ${
              activeClimateOverlay === 'precip'
                ? 'bg-[#33606E] text-white border-[#33606E]'
                : 'bg-[#FFFFFF] text-[#5E6963] border-[#D9DDD8] hover:bg-[#F4F5F3]'
            }`}
          >
            Rainfall
          </button>
          <button
            onClick={() => onToggleClimateOverlay(activeClimateOverlay === 'soil' ? null : 'soil')}
            className={`px-2 py-0.5 rounded border transition-colors ${
              activeClimateOverlay === 'soil'
                ? 'bg-[#10B981] text-white border-[#10B981]'
                : 'bg-[#FFFFFF] text-[#5E6963] border-[#D9DDD8] hover:bg-[#F4F5F3]'
            }`}
          >
            Soil moisture
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 @2xl:grid-cols-4 gap-2.5">
        <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2.5 rounded">
          <div className="text-[11.5px] text-[#5E6963] font-semibold">Air temperature</div>
          <div className="text-base font-bold text-[#16201B] font-mono mt-1">
            {data.mean_temperature_c}°C
          </div>
          <div className="text-[11.5px] text-[#5E6963]">Average at 2 m</div>
        </div>

        <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2.5 rounded">
          <div className="text-[11.5px] text-[#5E6963] font-semibold">Rainfall</div>
          <div className="text-base font-bold text-[#3B82F6] font-mono mt-1">
            {data.total_precipitation_mm.toLocaleString()} mm
          </div>
          <div className="text-[11.5px] text-[#5E6963]">Total for the period</div>
        </div>

        <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2.5 rounded">
          <div className="text-[11.5px] text-[#5E6963] font-semibold">Soil moisture</div>
          <div className="text-base font-bold text-[#10B981] font-mono mt-1">
            {data.mean_soil_moisture} m³/m³
          </div>
          <div className="text-[11.5px] text-[#5E6963]">Top 7 cm</div>
        </div>

        <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2.5 rounded">
          <div className="text-[11.5px] text-[#5E6963] font-semibold">Aridity</div>
          <div className="text-base font-bold text-[#1E5A43] font-mono mt-1">
            {data.aridity_index}
          </div>
          <div className="text-[11.5px] text-[#5E6963]">{data.climate_classification}</div>
        </div>
      </div>

      {/* Monthly Dual-Axis Time Series Chart */}
      {data.monthly_time_series && data.monthly_time_series.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[#3D4741] ">
            Monthly Climate Climatograph (Temperature vs Precipitation)
          </div>
          <div className="h-48 border border-[#D9DDD8] rounded bg-[#FFFFFF] p-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={data.monthly_time_series}
                margin={{ top: 10, right: 20, left: -10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" />
                <XAxis dataKey="month" tick={{ fill: '#5E6963', fontSize: 10 }} />
                {/* Left Axis: Precipitation (mm) */}
                <YAxis
                  yAxisId="left"
                  tick={{ fill: '#3B82F6', fontSize: 10 }}
                  unit="mm"
                />
                {/* Right Axis: Temperature (°C) */}
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fill: '#EF4444', fontSize: 10 }}
                  unit="°C"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #D9DDD8',
                    borderRadius: 4,
                    fontSize: 11,
                    fontFamily: 'IBM Plex Mono, monospace',
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: 11, fontFamily: 'IBM Plex Sans, sans-serif' }}
                />
                <Bar
                  yAxisId="left"
                  dataKey="precip_mm"
                  name="Precipitation (mm)"
                  fill="#93C5FD"
                  radius={[3, 3, 0, 0]}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="temp_c"
                  name="Temperature (°C)"
                  stroke="#EF4444"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#EF4444' }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
