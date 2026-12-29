'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  ResponsiveContainer,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';

/* ─── Interfaces ─────────────────────────────────────────────── */

interface ClassData {
  id: number;
  area_ha: number;
  pixel_count: number;
  percentage: number;
}

interface TransitionFlow {
  from_class: string;
  to_class: string;
  area_ha: number;
  pct_of_source: number;
  trajectory: string;
}

export interface WaterDynamicsData {
  status: string;
  aoi_area_ha: number;
  mean_water_extent_ha: number;
  max_water_extent_ha: number;
  min_water_extent_ha: number;
  permanent_water_ha: number;
  seasonal_water_ha: number;
  year: number;
  quarters_measured: number;
  quarterly_series: Array<{ quarter: string; water_area_ha: number | null; observed_pct: number }>;
}

export interface TerrainData {
  status: string;
  source: string;
  aoi_area_ha: number;
  elevation: {
    min_m: number;
    max_m: number;
    mean_m: number;
    relief_m: number;
  };
  slope: {
    mean_deg: number;
    max_deg: number;
    steep_slopes_pct: number;
    steep_slopes_ha: number;
  };
  slope_distribution: Array<{
    id: number;
    name: string;
    min: number;
    max: number;
    area_ha: number;
    percentage: number;
    color: string;
    hazard: string;
  }>;
  aspect_distribution: Array<{
    cardinal: string;
    degrees: string;
    area_ha: number;
    percentage: number;
  }>;
  hazard_cross_matrix: {
    vulnerability_score: number;
    vulnerability_rating: string;
    high_erosion_bare_ground_ha: number;
    urban_slope_risk_ha: number;
    flat_inundation_basin_ha: number;
    geotechnical_notes: string[];
  };
  tile_urls: {
    slope?: string | null;
    elevation?: string | null;
    hillshade?: string | null;
  };
}

export interface SpectralData {
  total_area_ha: number;
  ndbi: {
    mean: number;
    min: number;
    max: number;
    std_dev: number;
    built_area_ha: number;
    built_percentage: number;
    tile_url?: string | null;
  };
  mndwi: {
    mean: number;
    min: number;
    max: number;
    std_dev: number;
    water_area_ha: number;
    water_percentage: number;
    tile_url?: string | null;
  };
  nbr: {
    mean: number;
    min: number;
    max: number;
    std_dev: number;
    burn_severity_breakdown: Array<{
      tier: string;
      range: string;
      count: number;
      percentage: number;
      color: string;
      description: string;
    }>;
    tile_url?: string | null;
  };
}

interface DashboardChartsProps {
  statistics?: Record<string, ClassData>;
  totalArea?: number;
  waterDynamicsData?: WaterDynamicsData | null;
  terrainData?: TerrainData | null;
  spectralData?: SpectralData | null;
  onSelectLayer?: (layer: string) => void;
}

/* ─── Colour Palette ─────────────────────────────────────────── */

const LULC_COLORS: Record<string, string> = {
  Water: '#419BDF',
  Forest: '#397D49',
  Grass: '#88B053',
  Wetland: '#7A87C6',
  Agriculture: '#E49635',
  Shrub: '#DFC35A',
  Urban: '#C4281B',
  'Bare Land': '#A59B8F',
  'Snow/Ice': '#B39FE1',
};

/* ─── Custom Tooltip ─────────────────────────────────────────── */

const CustomTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-2.5 rounded shadow-xl text-[#16201B] font-sans print:hidden">
        <p className="text-xs font-semibold flex items-center gap-2 text-[#16201B]">
          <span
            className="w-2.5 h-2.5 rounded-xs"
            style={{ backgroundColor: data.color }}
          />
          {data.name}
        </p>
        <p className="text-[11.5px] mt-1 text-[#5E6963]">
          Area:{' '}
          <span className="text-[#16201B] font-mono font-medium">
            {data.area?.toLocaleString() ?? '--'} ha
          </span>
        </p>
        <p className="text-[11.5px] text-[#5E6963]">
          Share:{' '}
          <span className="text-[#16201B] font-mono font-medium">{data.value}%</span>
        </p>
        {data.pixelCount != null && (
          <p className="text-[11.5px] text-[#5E6963]">
            Pixels:{' '}
            <span className="text-[#16201B] font-mono font-medium">
              {data.pixelCount.toLocaleString()}
            </span>
          </p>
        )}
      </div>
    );
  }
  return null;
};

/* ─── Main Component ─────────────────────────────────────────── */

export default function DashboardCharts({
  statistics,
  totalArea,
  waterDynamicsData,
  terrainData,
  spectralData,
  onSelectLayer,
}: DashboardChartsProps) {
  /* ── Derived data ── */
  const chartData = useMemo(
    () =>
      Object.entries(statistics || {})
        .map(([name, data]) => ({
          name,
          value: data.percentage,
          area: data.area_ha,
          pixelCount: data.pixel_count,
          color: LULC_COLORS[name] || '#8CA0AA',
        }))
        .sort((a, b) => b.area - a.area),
    [statistics],
  );

  /* ── Summary metrics ── */
  const totalClasses = chartData.length;
  const dominantClass = chartData[0]?.name ?? '--';
  const dominantPct = chartData[0]?.value ?? 0;

  // Shannon Diversity Index  H = -Σ(p_i * ln(p_i))
  const shannonIndex = useMemo(() => {
    let h = 0;
    for (const d of chartData) {
      const p = d.value / 100;
      if (p > 0) h -= p * Math.log(p);
    }
    return h;
  }, [chartData]);

  const maxShannon = totalClasses > 0 ? Math.log(totalClasses) : 1;
  const evenness = maxShannon > 0 ? shannonIndex / maxShannon : 0;

  const totalPixels = useMemo(
    () => chartData.reduce((sum, d) => sum + d.pixelCount, 0),
    [chartData],
  );

  /* ── Linked highlight: hovering a class in any chart or the table picks it out in all of them ── */
  const [hovered, setHovered] = useState<string | null>(null);
  const fade = (name: string) => (hovered && hovered !== name ? 0.25 : 1);

  /* ── Empty state ── */
  if (!statistics || Object.keys(statistics).length === 0) {
    return (
      <p className="panel-text">Class areas appear here once the area has been analysed.</p>
    );
  }

  return (
    <div
      className="space-y-5 print:space-y-4"
    >
      <dl className="report-facts">
        <div><dt>Area</dt><dd>{(totalArea ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} ha</dd></div>
        <div><dt>Classes found</dt><dd>{chartData.length}</dd></div>
        <div><dt>Largest class</dt><dd>{dominantClass}, {dominantPct}%</dd></div>
        <div><dt>Shannon diversity</dt><dd>{shannonIndex.toFixed(2)}, evenness {evenness.toFixed(2)}</dd></div>
      </dl>

      {/* ───────────── Area by class ───────────── */}
        {/* ─ Bar Chart ─ */}
        <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-3.5 rounded print:border-slate-300 print:bg-white shadow-xs">
          <h4 className="text-[11.5px] font-semibold text-[#3D4741]  mb-3 print:text-slate-600">
            Area by class (ha)
          </h4>
          <div className="h-64 print:h-56">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart
                data={chartData}
                margin={{ top: 10, right: 10, left: 0, bottom: 14 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" />
                <XAxis
                  dataKey="name"
                  stroke="#B4BBB5"
                  fontSize={10}
                  fontFamily="IBM Plex Sans, sans-serif"
                  tick={{ fill: '#5E6963' }}
                  tickLine={false}
                  interval={0}
                  angle={-30}
                  textAnchor="end"
                  height={56}
                />
                <YAxis stroke="#B4BBB5" fontSize={10} fontFamily="IBM Plex Mono, monospace" tick={{ fill: '#5E6963' }} tickLine={false} />
                <Tooltip content={<CustomTooltip />} />
                <Bar
                  dataKey="area"
                  onMouseEnter={(d: any) => setHovered(d?.name ?? d?.payload?.name ?? null)}
                  onMouseLeave={() => setHovered(null)}
                  radius={[3, 3, 0, 0]}
                  animationDuration={900}
                  animationEasing="ease-out"
                >
                  {chartData.map((entry, i) => (
                    <Cell key={`bar-${i}`} fill={entry.color} fillOpacity={fade(entry.name)} style={{ transition: 'fill-opacity 150ms' }} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

      {/* ───────────── Enhanced Data Table ───────────── */}
      <div className="bg-[#FFFFFF] border border-[#D9DDD8] rounded overflow-hidden shadow-xs print:border-slate-300 print:bg-white">
        <table className="w-full text-left text-xs border-collapse print:text-[11.5px]">
          <thead>
            <tr className="bg-[#F4F5F3] text-[#3D4741]  font-semibold border-b border-[#D9DDD8] print:bg-slate-100 print:text-slate-600">
              <th className="py-2.5 px-2.5 @md:px-3.5">Class</th>
              <th className="py-2.5 px-2.5 @md:px-3.5 text-right">Area (ha)</th>
              <th className="py-2.5 px-2.5 @md:px-3.5 text-right">Pixels</th>
              <th className="py-2.5 px-2.5 @md:px-3.5 text-right @md:w-44">Share</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D9DDD8] print:divide-slate-200">
            {chartData.map((row) => (
              <tr
                onMouseEnter={() => setHovered(row.name)}
                onMouseLeave={() => setHovered(null)}
                style={{ opacity: fade(row.name) === 1 ? 1 : 0.45, transition: 'opacity 150ms' }}
                key={row.name}
                className="hover:bg-[#F4F5F3]/60 text-[#16201B] font-medium transition-colors print:text-slate-800 print:hover:bg-transparent"
              >
                <td className="py-2 px-2.5 @md:px-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-xs flex-shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                    <span>{row.name}</span>
                  </div>
                </td>
                <td className="py-2 px-2.5 @md:px-3.5 text-right mono tabular-nums text-[#16201B]">
                  {row.area.toLocaleString()}
                </td>
                <td className="py-2 px-2.5 @md:px-3.5 text-right mono tabular-nums text-[#5E6963]">
                  {row.pixelCount.toLocaleString()}
                </td>
                <td className="py-2 px-2.5 @md:px-3.5">
                  <div className="flex items-center gap-2 justify-end">
                    <div className="hidden @md:block w-24 h-1.5 bg-[#E9ECE8] rounded-full overflow-hidden print:bg-slate-200 flex-shrink-0">
                      <div
                        className="h-full rounded-full transition-all duration-800 ease-out"
                        style={{
                          width: `${row.value}%`,
                          backgroundColor: row.color,
                        }}
                      />
                    </div>
                    <span className="mono tabular-nums w-10 text-right text-[11.5px] text-[#16201B]">{row.value}%</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-[#F4F5F3] text-[#16201B] font-semibold border-t border-[#D9DDD8] print:bg-slate-50 print:text-slate-800">
              <td className="py-2.5 px-2.5 @md:px-3.5">Total</td>
              <td className="py-2.5 px-2.5 @md:px-3.5 text-right mono tabular-nums">
                {totalArea?.toLocaleString() ?? '--'}
              </td>
              <td className="py-2.5 px-2.5 @md:px-3.5 text-right mono tabular-nums text-[#5E6963]">
                {totalPixels.toLocaleString()}
              </td>
              <td className="py-2.5 px-2.5 @md:px-3.5 text-right mono tabular-nums">100%</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* ───────────── Seasonal Dynamics & Flood Risk Card ───────────── */}
      {waterDynamicsData && (
        <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-4 rounded space-y-4 print:border-slate-300 print:bg-white shadow-xs">
          <div className="flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-2 border-b border-[#D9DDD8] pb-2.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#16201B] ">
                  Open water through the year
                </span>
              </div>
              <p className="text-[11.5px] text-[#5E6963] mt-0.5">
                Measured in {waterDynamicsData.quarters_measured} of 4 quarters of {waterDynamicsData.year}. Quarters hidden by cloud are left blank.
              </p>
            </div>

          </div>

          {/* Quick Metrics */}
          <div className="grid grid-cols-2 @md:grid-cols-4 gap-2 text-center">
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Average</span>
              <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">{waterDynamicsData.mean_water_extent_ha} ha</div>
            </div>
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Always water</span>
              <div className="text-sm font-bold text-[#33606E] font-mono mt-0.5">{waterDynamicsData.permanent_water_ha} ha</div>
            </div>
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Seasonal</span>
              <div className="text-sm font-bold text-[#33606E] font-mono mt-0.5">{waterDynamicsData.seasonal_water_ha} ha</div>
            </div>
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Most, least</span>
              <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">{waterDynamicsData.max_water_extent_ha} / {waterDynamicsData.min_water_extent_ha} ha</div>
            </div>
          </div>

          {/* Monthly Area Chart */}
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={waterDynamicsData.quarterly_series} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="waterGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#33606E" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#33606E" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" vertical={false} />
                <XAxis dataKey="quarter" tick={{ fill: '#5E6963', fontSize: 10 }} />
                <YAxis tick={{ fill: '#5E6963', fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #D9DDD8',
                    borderRadius: 4,
                    fontSize: 11,
                    fontFamily: 'IBM Plex Mono, monospace'
                  }}
                  formatter={(val: any) => [`${val} ha`, 'Water Area']}
                />
                <Area type="monotone" dot dataKey="water_area_ha" stroke="#33606E" strokeWidth={2} fillOpacity={1} fill="url(#waterGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* ───────────── Terrain and slope Card ───────────── */}
      {terrainData && (
        <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-4 rounded space-y-4 print:border-slate-300 print:bg-white shadow-xs">
          <div className="flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-2 border-b border-[#D9DDD8] pb-2.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#16201B] ">
                  Terrain and slope
                </span>
                <span className="text-[11.5px] px-1.5 py-0.5 rounded bg-[#E3EEE8] text-[#1E5A43] border border-[#1E5A43]/40 font-mono">
                  {terrainData.source || "Copernicus 30 m"}
                </span>
              </div>
              <p className="text-[11.5px] text-[#5E6963] mt-0.5">
                Height, steepness and which land cover sits on the steep ground.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono">
              <span className={`px-2 py-0.5 rounded border ${
                terrainData.hazard_cross_matrix.vulnerability_rating === 'Critical' ? 'bg-[#FBEBEA] border-[#A84E42]/40 text-[#A84E42]' :
                terrainData.hazard_cross_matrix.vulnerability_rating === 'High' ? 'bg-[#FBEBEA] border-[#A84E42]/30 text-[#A84E42]' :
                terrainData.hazard_cross_matrix.vulnerability_rating === 'Moderate' ? 'bg-[#E3EEE8] border-[#1E5A43]/30 text-[#1E5A43]' :
                'bg-[#E6EFE9] border-[#4C6B59]/30 text-[#4C6B59]'
              }`}>
                Erosion risk: {terrainData.hazard_cross_matrix.vulnerability_rating} ({terrainData.hazard_cross_matrix.vulnerability_score}/100)
              </span>
              <span className="px-2 py-0.5 rounded border bg-[#F4F5F3] border-[#D9DDD8] text-[#16201B]">
                Relief: {terrainData.elevation.relief_m}m
              </span>
            </div>
          </div>

          {/* Topographic KPIs */}
          <div className="grid grid-cols-2 @md:grid-cols-3 @2xl:grid-cols-6 gap-2 text-center">
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Lowest</span>
              <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">{terrainData.elevation.min_m} m</div>
              <span className="text-[11.5px] text-[#5E6963]">Above sea level</span>
            </div>

            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Highest</span>
              <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">{terrainData.elevation.max_m} m</div>
              <span className="text-[11.5px] text-[#5E6963]">Above sea level</span>
            </div>

            <div className="bg-[#F4F5F3] border border-[#1E5A43]/30 p-2 rounded">
              <span className="text-[11.5px] text-[#1E5A43] font-semibold">Relief</span>
              <div className="text-sm font-bold text-[#1E5A43] font-mono mt-0.5">{terrainData.elevation.relief_m} m</div>
              <span className="text-[11.5px] text-[#5E6963]">High to low</span>
            </div>

            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Mean Slope</span>
              <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">{terrainData.slope.mean_deg}°</div>
              <span className="text-[11.5px] text-[#5E6963]">Average</span>
            </div>

            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded">
              <span className="text-[11.5px] text-[#5E6963] font-semibold">Max Slope</span>
              <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">{terrainData.slope.max_deg}°</div>
              <span className="text-[11.5px] text-[#5E6963]">Steepest</span>
            </div>

            <div className="bg-[#F4F5F3] border border-[#A84E42]/30 p-2 rounded">
              <span className="text-[11.5px] text-[#A84E42] font-semibold">Steep (&gt;=25°)</span>
              <div className="text-sm font-bold text-[#A84E42] font-mono mt-0.5">{terrainData.slope.steep_slopes_pct}%</div>
              <span className="text-[11.5px] text-[#5E6963]">{terrainData.slope.steep_slopes_ha} ha</span>
            </div>
          </div>

          {/* 5-Tier Geotechnical Slope Classification */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold text-[#3D4741] ">
                Area by steepness
              </span>
              <span className="text-[11.5px] text-[#5E6963] font-mono"></span>
            </div>

            <div className="space-y-2">
              {terrainData.slope_distribution.map((tier) => (
                <div key={tier.id} className="bg-[#F4F5F3] border border-[#D9DDD8] p-2 rounded flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: tier.color }}></span>
                      <span className="font-semibold text-[#16201B]">{tier.name}</span>
                      <span className="text-[11.5px] text-[#5E6963] hidden sm:inline">: {tier.hazard}</span>
                    </div>
                    <div className="font-mono tabular-nums text-right flex items-center gap-3">
                      <span className="text-[#16201B] font-medium">{tier.area_ha.toLocaleString()} ha</span>
                      <span className="w-12 text-right text-[#1E5A43] font-semibold">{tier.percentage}%</span>
                    </div>
                  </div>
                  {/* Progress bar */}
                  <div className="w-full h-1.5 bg-[#E9ECE8] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.max(tier.percentage, 0.5))}%`,
                        backgroundColor: tier.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Aspect & Cross-Hazard Two-Column Grid */}
          <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-3">
            {/* Solar Aspect Exposure Chart */}
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-3 rounded space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-[#3D4741] ">
                  Which way slopes face
                </span>
                <span className="text-[11.5px] text-[#5E6963] font-mono"></span>
              </div>
              <div className="h-40">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={terrainData.aspect_distribution} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" vertical={false} />
                    <XAxis dataKey="cardinal" tick={{ fill: '#5E6963', fontSize: 10 }} />
                    <YAxis unit="%" tick={{ fill: '#5E6963', fontSize: 9.5 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #D9DDD8',
                        borderRadius: 4,
                        fontSize: 11,
                        fontFamily: 'IBM Plex Mono, monospace'
                      }}
                      formatter={(val: any, name: any, item: any) => [`${val}% (${item.payload.area_ha} ha)`, `Facing ${item.payload.degrees}`]}
                    />
                    <Bar dataKey="percentage" fill="#8F6A1C" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Geotechnical & Erosion Hazard Matrix */}
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-3 rounded space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-[#3D4741] ">
                  Land cover on slopes
                </span>
                <span className="text-[11.5px] text-[#1E5A43] font-mono font-semibold">What it means</span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-[#FFFFFF] border border-[#A84E42]/30 p-2 rounded">
                  <div className="text-[11.5px] text-[#A84E42] font-semibold">Bare and steep</div>
                  <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">
                    {terrainData.hazard_cross_matrix.high_erosion_bare_ground_ha} ha
                  </div>
                  <div className="text-[11.5px] text-[#5E6963]">Bare/Scrub &gt;= 25°</div>
                </div>

                <div className="bg-[#FFFFFF] border border-[#1E5A43]/30 p-2 rounded">
                  <div className="text-[11.5px] text-[#1E5A43] font-semibold">Built on slopes</div>
                  <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">
                    {terrainData.hazard_cross_matrix.urban_slope_risk_ha} ha
                  </div>
                  <div className="text-[11.5px] text-[#5E6963]">Built-up &gt;= 15°</div>
                </div>

                <div className="bg-[#FFFFFF] border border-[#33606E]/30 p-2 rounded">
                  <div className="text-[11.5px] text-[#33606E] font-semibold">Flat, low ground</div>
                  <div className="text-sm font-bold text-[#16201B] font-mono mt-0.5">
                    {terrainData.hazard_cross_matrix.flat_inundation_basin_ha} ha
                  </div>
                  <div className="text-[11.5px] text-[#5E6963]">Low gradient &lt;= 3°</div>
                </div>
              </div>

              {/* Geotechnical Commentary */}
              <div className="space-y-1 pt-1 border-t border-[#D9DDD8]">
                {terrainData.hazard_cross_matrix.geotechnical_notes.map((note, idx) => (
                  <div key={idx} className="flex items-start gap-1.5 text-[11.5px] text-[#3D4741]">
                    <span className="text-[#1E5A43] font-bold mt-0.5">•</span>
                    <span>{note}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ───────────── Multispectral Indices Explorer Card ───────────── */}
      {spectralData && (
        <div className="bg-[#FFFFFF] border border-[#D9DDD8] rounded p-4 space-y-4 shadow-xs">
          <div className="flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-2 border-b border-[#D9DDD8] pb-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold  text-[#16201B]">
                  Built-up, water and burn indices
                </h3>
              </div>
              <p className="text-[11.5px] text-[#5E6963] mt-0.5">
                Simple band ratios. They respond to bare soil and dry grass too, so read them as signals, not as areas of land cover.
              </p>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <span className="px-2 py-0.5 rounded border border-[#D9DDD8] bg-[#F4F5F3] text-[#16201B] mono text-[11.5px]">
                AOI: {spectralData.total_area_ha?.toLocaleString() ?? '--'} ha
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 @2xl:grid-cols-3 gap-3">
            {/* NDBI Card */}
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-3 rounded space-y-2.5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#1E5A43] flex items-center gap-1.5">
                    <span>Built-up (NDBI)</span>
                  </div>
                  {onSelectLayer && (
                    <button
                      type="button"
                      onClick={() => onSelectLayer('ndbi')}
                      className="text-[11.5px] px-2 py-0.5 rounded bg-[#FFFFFF] hover:bg-[#E9ECE8] text-[#16201B] border border-[#D9DDD8] transition cursor-pointer font-medium"
                    >
                      Show
                    </button>
                  )}
                </div>
                <div className="text-[11.5px] text-[#5E6963] mt-0.5">Formula: (SWIR1 - NIR) / (SWIR1 + NIR)</div>

                <div className="grid grid-cols-2 gap-2 text-center mt-2.5">
                  <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-1.5 rounded">
                    <div className="text-[11.5px] text-[#5E6963] font-semibold">Mean NDBI</div>
                    <div className="text-sm font-bold text-[#16201B] mono mt-0.5">
                      {spectralData.ndbi.mean > 0 ? `+${spectralData.ndbi.mean}` : spectralData.ndbi.mean}
                    </div>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#1E5A43]/30 p-1.5 rounded">
                    <div className="text-[11.5px] text-[#1E5A43] font-semibold">Built-up signal</div>
                    <div className="text-sm font-bold text-[#16201B] mono mt-0.5">
                      {spectralData.ndbi.built_area_ha} ha
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11.5px] text-[#5E6963] mb-1">
                  <span>Share of area</span>
                  <span className="text-[#16201B] mono font-bold">{spectralData.ndbi.built_percentage}%</span>
                </div>
                <div className="w-full h-1.5 bg-[#E9ECE8] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#1E5A43]"
                    style={{ width: `${Math.min(100, Math.max(0, spectralData.ndbi.built_percentage))}%` }}
                  />
                </div>
                <div className="text-[11.5px] text-[#5E6963] mt-1.5">
                  High over concrete, asphalt and rock, but also over dry bare soil.
                </div>
              </div>
            </div>

            {/* MNDWI Card */}
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-3 rounded space-y-2.5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#33606E] flex items-center gap-1.5">
                    <span>Water (MNDWI)</span>
                  </div>
                  {onSelectLayer && (
                    <button
                      type="button"
                      onClick={() => onSelectLayer('mndwi')}
                      className="text-[11.5px] px-2 py-0.5 rounded bg-[#FFFFFF] hover:bg-[#E9ECE8] text-[#16201B] border border-[#D9DDD8] transition cursor-pointer font-medium"
                    >
                      Show
                    </button>
                  )}
                </div>
                <div className="text-[11.5px] text-[#5E6963] mt-0.5">Formula: (Green - SWIR1) / (Green + SWIR1)</div>

                <div className="grid grid-cols-2 gap-2 text-center mt-2.5">
                  <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-1.5 rounded">
                    <div className="text-[11.5px] text-[#5E6963] font-semibold">Mean MNDWI</div>
                    <div className="text-sm font-bold text-[#16201B] mono mt-0.5">
                      {spectralData.mndwi.mean > 0 ? `+${spectralData.mndwi.mean}` : spectralData.mndwi.mean}
                    </div>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#33606E]/30 p-1.5 rounded">
                    <div className="text-[11.5px] text-[#33606E] font-semibold">Water</div>
                    <div className="text-sm font-bold text-[#16201B] mono mt-0.5">
                      {spectralData.mndwi.water_area_ha} ha
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11.5px] text-[#5E6963] mb-1">
                  <span>Share of area</span>
                  <span className="text-[#16201B] mono font-bold">{spectralData.mndwi.water_percentage}%</span>
                </div>
                <div className="w-full h-1.5 bg-[#E9ECE8] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#33606E]"
                    style={{ width: `${Math.min(100, Math.max(0, spectralData.mndwi.water_percentage))}%` }}
                  />
                </div>
                <div className="text-[11.5px] text-[#5E6963] mt-1.5">
                  High over open water such as rivers and reservoirs.
                </div>
              </div>
            </div>

            {/* NBR Card */}
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-3 rounded space-y-2.5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#8F6A1C] flex items-center gap-1.5">
                    <span>Burn (NBR)</span>
                  </div>
                  {onSelectLayer && (
                    <button
                      type="button"
                      onClick={() => onSelectLayer('nbr')}
                      className="text-[11.5px] px-2 py-0.5 rounded bg-[#FFFFFF] hover:bg-[#E9ECE8] text-[#16201B] border border-[#D9DDD8] transition cursor-pointer font-medium"
                    >
                      Show
                    </button>
                  )}
                </div>
                <div className="text-[11.5px] text-[#5E6963] mt-0.5">Formula: (NIR - SWIR2) / (NIR + SWIR2)</div>

                <div className="grid grid-cols-2 gap-2 text-center mt-2.5">
                  <div className="bg-[#FFFFFF] border border-[#D9DDD8] p-1.5 rounded">
                    <div className="text-[11.5px] text-[#5E6963] font-semibold">Mean NBR</div>
                    <div className="text-sm font-bold text-[#16201B] mono mt-0.5">
                      {spectralData.nbr.mean > 0 ? `+${spectralData.nbr.mean}` : spectralData.nbr.mean}
                    </div>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#8F6A1C]/30 p-1.5 rounded">
                    <div className="text-[11.5px] text-[#8F6A1C] font-semibold">High severity</div>
                    <div className="text-sm font-bold text-[#16201B] mono mt-0.5">
                      {spectralData.nbr.burn_severity_breakdown[0]?.percentage ?? 0}%
                    </div>
                  </div>
                </div>
              </div>

              {/* 4-Tier Severity Distribution */}
              <div className="space-y-1">
                <div className="text-[11.5px] text-[#5E6963] font-semibold">
                  By severity
                </div>
                <div className="flex h-2 w-full rounded-full overflow-hidden bg-[#E9ECE8]">
                  {spectralData.nbr.burn_severity_breakdown.map((t, i) => (
                    <div
                      key={i}
                      style={{ width: `${t.percentage}%`, backgroundColor: t.color }}
                      title={`${t.tier}: ${t.percentage}%`}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11.5px] text-[#5E6963] pt-0.5">
                  {spectralData.nbr.burn_severity_breakdown.map((t, i) => (
                    <div key={i} className="flex items-center gap-1 truncate">
                      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: t.color }} />
                      <span className="truncate">{t.tier.split('/')[0]}:</span>
                      <span className="mono text-[#16201B] font-semibold">{t.percentage}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ───────────── Print Footer ───────────── */}
      <div className="hidden print:block text-center text-[11.5px] text-slate-400 pt-2 border-t border-slate-200 mt-4">
        GeoClass land cover report, {' '}
        {new Date().toLocaleDateString()} • Shannon H′ = {shannonIndex.toFixed(3)} •
        Evenness = {evenness.toFixed(3)}
      </div>
    </div>
  );
}

