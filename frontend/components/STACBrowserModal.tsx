'use client';

import React, { useState, useEffect } from 'react';
import { Cloud, X, Search, CheckCircle2, Loader2 } from 'lucide-react';

export interface STACScene {
  id: string;
  collection: string;
  platform: string;
  datetime?: string;
  acquisition_datetime?: string;
  date?: string;
  cloud_cover: number | null;
  resolution_m: number;
  bands?: string[];
  bounds?: number[][];
  thumbnail_url?: string;
  properties?: Record<string, any>;
}

interface STACBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  aoiCoords: number[][] | null;
  startDate: string;
  endDate: string;
  apiBase?: string;
  onApplySceneSettings?: (startDate: string, endDate: string, sensor: string) => void;
}

const AVAILABLE_COLLECTIONS = [
  { id: 'sentinel-2', name: 'Sentinel-2 MSI', org: 'Copernicus / ESA', res: '10m', type: 'optical', badge: '#306840' },
  { id: 'landsat-8', name: 'Landsat 8 OLI/TIRS', org: 'USGS / NASA', res: '30m', type: 'optical', badge: '#2980b9' },
  { id: 'landsat-9', name: 'Landsat 9 OLI-2', org: 'USGS / NASA', res: '30m', type: 'optical', badge: '#16a085' },
  { id: 'sentinel-1', name: 'Sentinel-1 C-SAR', org: 'Copernicus / ESA', res: '10m', type: 'radar', badge: '#8e44ad' }
];

export function STACBrowserModal({
  isOpen,
  onClose,
  aoiCoords,
  startDate: initialStart,
  endDate: initialEnd,
  apiBase,
  onApplySceneSettings
}: STACBrowserModalProps) {
  const [selectedCollections, setSelectedCollections] = useState<string[]>([
    'sentinel-2',
    'landsat-8',
    'landsat-9',
    'sentinel-1'
  ]);
  const [startDate, setStartDate] = useState(initialStart || '2024-01-01');
  const [endDate, setEndDate] = useState(initialEnd || '2024-12-31');
  const [maxCloud, setMaxCloud] = useState<number>(30);
  const [scenes, setScenes] = useState<STACScene[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedScene, setSelectedScene] = useState<STACScene | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'optical' | 'radar'>('all');

  useEffect(() => {
    if (initialStart) setStartDate(initialStart);
    if (initialEnd) setEndDate(initialEnd);
  }, [initialStart, initialEnd]);

  useEffect(() => {
    if (isOpen && aoiCoords && aoiCoords.length >= 3) {
      handleSearch();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCollectionToggle = (colId: string) => {
    if (selectedCollections.includes(colId)) {
      if (selectedCollections.length > 1) {
        setSelectedCollections(selectedCollections.filter(c => c !== colId));
      }
    } else {
      setSelectedCollections([...selectedCollections, colId]);
    }
  };

  const handleSearch = async () => {
    if (!aoiCoords || aoiCoords.length < 3) {
      setError('Please draw an Area of Interest on the map before searching satellite scenes.');
      return;
    }

    setLoading(true);
    setError(null);
    setSelectedScene(null);

    const rawApiBase = (
      apiBase ||
      process.env.NEXT_PUBLIC_API_BASE_URL ||
      process.env.NEXT_PUBLIC_BACKEND_URL ||
      'http://localhost:8000'
    ).trim();
    const normalizedApiBase =
      rawApiBase.startsWith('http://') || rawApiBase.startsWith('https://')
        ? rawApiBase
        : `https://${rawApiBase}`;
    const backendUrl = normalizedApiBase.replace(/\/$/, '');

    try {
      const res = await fetch(`${backendUrl}/api/stac/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords: aoiCoords,
          start_date: startDate,
          end_date: endDate,
          collections: selectedCollections,
          max_cloud_cover: maxCloud,
          limit: 30
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Search failed with status ${res.status}`);
      }

      const data = await res.json();
      
      // Defensively extract feature array from all potential response structures
      let parsedScenes: STACScene[] = [];
      if (Array.isArray(data?.features)) {
        parsedScenes = data.features;
      } else if (data?.features && Array.isArray(data.features.features)) {
        parsedScenes = data.features.features;
      } else if (Array.isArray(data)) {
        parsedScenes = data;
      }

      setScenes(parsedScenes);
      if (parsedScenes.length > 0) {
        setSelectedScene(parsedScenes[0]);
      } else {
        setSelectedScene(null);
      }
    } catch (err: any) {
      console.error('STAC query error:', err);
      setError(err.message || 'Failed to query STAC catalog scenes.');
      setScenes([]);
    } finally {
      setLoading(false);
    }
  };

  const safeScenes = Array.isArray(scenes) ? scenes : [];
  const filteredScenes = safeScenes.filter(s => {
    if (!s || !s.collection) return false;
    if (filterType === 'optical') {
      return s.collection.includes('sentinel-2') || s.collection.includes('landsat');
    }
    if (filterType === 'radar') {
      return s.collection.includes('sentinel-1');
    }
    return true;
  });

  const handleApplyScene = (scene: STACScene) => {
    if (!onApplySceneSettings) return;

    // Extract acquisition date safely
    const rawDate = scene.date || scene.datetime || scene.acquisition_datetime;
    const sceneDate = rawDate ? new Date(rawDate) : new Date();
    
    // Determine target date window around scene acquisition date (plus/minus 15 days)
    const startWindow = new Date(sceneDate);
    startWindow.setDate(sceneDate.getDate() - 15);
    const endWindow = new Date(sceneDate);
    endWindow.setDate(sceneDate.getDate() + 15);

    const fmt = (d: Date) => d.toISOString().split('T')[0];
    const targetSensor = (scene.collection || '').includes('landsat') ? 'landsat' : 'sentinel_2';

    onApplySceneSettings(fmt(startWindow), fmt(endWindow), targetSensor);
    onClose();
  };

  const getSceneDisplayDate = (scene: STACScene): string => {
    if (scene.date) return scene.date;
    if (scene.acquisition_datetime) return scene.acquisition_datetime.split(' ')[0];
    if (scene.datetime) {
      return scene.datetime.includes('T') ? scene.datetime.split('T')[0] : scene.datetime.split(' ')[0];
    }
    return '';
  };

  const getSceneFullDatetime = (scene: STACScene): string => {
    return (scene.acquisition_datetime || scene.datetime || scene.date || '')
      .replace('T', ' ')
      .replace('Z', ' UTC');
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center p-2 sm:p-4">
      <div className="bg-[#FFFFFF] border border-[#D9DDD8] rounded w-full max-w-5xl h-[92vh] max-h-[850px] shadow-xl flex flex-col overflow-hidden text-[#16201B] animate-in fade-in zoom-in-95 duration-200">
        
        {/* Top Header */}
        <div className="flex items-center justify-between px-3.5 sm:px-5 py-3 bg-[#F4F5F3] border-b border-[#D9DDD8]">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-semibold tracking-tight text-[#16201B]">Satellite scenes</h3>
              </div>
              <p className="text-[11.5px] sm:text-[11px] text-[#5E6963] line-clamp-1">
                Every scene over your area in this period
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded text-[#5E6963] hover:text-[#16201B] hover:bg-[#FFFFFF] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Controls Bar */}
        <div className="px-3.5 sm:px-5 py-2.5 bg-[#FFFFFF] border-b border-[#D9DDD8] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          {/* Collections Selector */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[#5E6963] text-[11px] mr-1 flex items-center gap-1 font-medium">
              Satellites
            </span>
            {AVAILABLE_COLLECTIONS.map(col => {
              const active = selectedCollections.includes(col.id);
              return (
                <button
                  key={col.id}
                  onClick={() => handleCollectionToggle(col.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition border flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? 'bg-[#E3EEE8] border-[#1E5A43] text-[#16201B]'
                      : 'bg-[#FFFFFF] border-[#D9DDD8] text-[#5E6963] hover:text-[#16201B]'
                  }`}
                >
                  {col.name} ({col.res})
                </button>
              );
            })}
          </div>

          {/* Date and Cloud Cover Filters */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1 bg-[#F4F5F3] border border-[#D9DDD8] rounded px-2 py-1">
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="bg-transparent text-[11px] text-[#16201B] focus:outline-none w-24 sm:w-auto"
              />
              <span className="text-[#5E6963]">→</span>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="bg-transparent text-[11px] text-[#16201B] focus:outline-none w-24 sm:w-auto"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-[#F4F5F3] border border-[#D9DDD8] rounded px-2 py-1">
              <input
                type="number"
                min="0"
                max="100"
                value={maxCloud}
                onChange={e => setMaxCloud(Number(e.target.value))}
                className="w-10 bg-transparent text-[11px] text-right text-[#16201B] focus:outline-none"
              />
              <span className="text-[11.5px] text-[#5E6963]">%</span>
            </div>

            <button
              onClick={handleSearch}
              disabled={loading}
              className="px-3.5 py-1 rounded bg-[#1E5A43] hover:bg-[#174A37] text-white font-medium text-[11px] flex items-center gap-1.5 transition shadow-none disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching...
                </>
              ) : (
                <>
                  Search
                </>
              )}
            </button>
          </div>
        </div>

        {/* Main Body */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          
          {/* Left Side: Scene List */}
          <div className="w-full md:w-7/12 h-1/2 md:h-auto border-b md:border-b-0 md:border-r border-[#D9DDD8] flex flex-col bg-[#FFFFFF]">
            {/* Filter Sub-bar */}
            <div className="px-4 py-2 bg-[#F4F5F3] border-b border-[#D9DDD8] flex items-center justify-between text-[11px]">
              <span className="text-[#5E6963]">
                {loading ? 'Searching…' : `${filteredScenes.length} scenes`}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setFilterType('all')}
                  className={`px-2 py-0.5 rounded text-[11.5px] cursor-pointer ${
                    filterType === 'all' ? 'bg-[#FFFFFF] border border-[#D9DDD8] text-[#16201B] font-semibold' : 'text-[#5E6963] hover:text-[#16201B]'
                  }`}
                >
                  All
                </button>
                <button
                  onClick={() => setFilterType('optical')}
                  className={`px-2 py-0.5 rounded text-[11.5px] cursor-pointer ${
                    filterType === 'optical' ? 'bg-[#FFFFFF] border border-[#D9DDD8] text-[#16201B] font-semibold' : 'text-[#5E6963] hover:text-[#16201B]'
                  }`}
                >
                  Optical
                </button>
                <button
                  onClick={() => setFilterType('radar')}
                  className={`px-2 py-0.5 rounded text-[11.5px] cursor-pointer ${
                    filterType === 'radar' ? 'bg-[#FFFFFF] border border-[#D9DDD8] text-[#16201B] font-semibold' : 'text-[#5E6963] hover:text-[#16201B]'
                  }`}
                >
                  Radar
                </button>
              </div>
            </div>

            {/* Error state */}
            {error && (
              <div className="m-4 p-3 bg-[#FDF2F0] border border-[#A84E42] rounded text-xs text-[#A84E42]">
                {error}
              </div>
            )}

            {/* Empty or loading state */}
            {!loading && filteredScenes.length === 0 && !error && (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-[#5E6963]">
                <p className="text-xs font-medium text-[#16201B]">No scenes match. Try a longer period or allow more cloud.</p>
                <p className="text-[11px] mt-1 max-w-xs text-[#5E6963]">
                  Try expanding the date range, increasing maximum cloud cover, or selecting more constellations.
                </p>
              </div>
            )}

            {/* Scene Scroll List */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#D9DDD8] p-2 space-y-1">
              {filteredScenes.map((scene) => {
                const isSelected = selectedScene?.id === scene.id;
                const isRadar = (scene.collection || '').includes('sentinel-1');
                const isLandsat = (scene.collection || '').includes('landsat');
                const bandsList = scene.bands || [];

                return (
                  <div
                    key={scene.id}
                    onClick={() => setSelectedScene(scene)}
                    className={`p-3 rounded cursor-pointer transition border ${
                      isSelected
                        ? 'bg-[#E3EEE8] border-[#1E5A43]'
                        : 'bg-[#FFFFFF] border-[#D9DDD8] hover:bg-[#F4F5F3]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11.5px] font-mono px-2 py-0.5 rounded border ${
                            isRadar
                              ? 'bg-[#FFFFFF] border-[#33606E] text-[#33606E]'
                              : isLandsat
                              ? 'bg-[#FFFFFF] border-[#8F6A1C] text-[#8F6A1C]'
                              : 'bg-[#E6EFE9] border-[#4C6B59] text-[#4C6B59]'
                          }`}
                        >
                          {scene.platform}
                        </span>
                        <span className="text-[11.5px] text-[#5E6963] font-mono">
                          {scene.resolution_m} m
                        </span>
                      </div>
                      <span className="text-[11px] text-[#16201B] font-mono font-medium">
                        {getSceneDisplayDate(scene)}
                      </span>
                    </div>

                    <p className="text-[11px] font-mono text-[#3D4741] mt-1.5 truncate">
                      {scene.id}
                    </p>

                    <div className="flex items-center justify-between mt-2 pt-2 border-t border-[#D9DDD8] text-[11.5px]">
                      <div className="flex items-center gap-3">
                        {scene.cloud_cover !== null && scene.cloud_cover !== undefined ? (
                          <span className="flex items-center gap-1 text-[#5E6963]">
                            {scene.cloud_cover.toFixed(1)}% cloud
                          </span>
                        ) : (
                          <span className="text-[#33606E]">SAR Microwave</span>
                        )}
                        <span className="text-[#5E6963]">
                          {bandsList.length} bands
                        </span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleApplyScene(scene);
                        }}
                        className="px-2 py-0.5 rounded bg-[#FFFFFF] border border-[#D9DDD8] hover:bg-[#1E5A43] hover:border-[#1E5A43] hover:text-white text-[#16201B] flex items-center gap-1 transition cursor-pointer"
                      >
                        Load 
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Side: Detailed Granule Inspector */}
          <div className="w-full md:w-5/12 h-1/2 md:h-auto bg-[#F4F5F3] flex flex-col p-3 sm:p-5 overflow-y-auto">
            {selectedScene ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between pb-3 border-b border-[#D9DDD8]">
                  <div>
                    <span className="text-[11.5px] font-mono text-[#5E6963]">
                      Scene
                    </span>
                    <h4 className="text-sm font-semibold text-[#16201B] mt-0.5">
                      {selectedScene.platform}
                    </h4>
                    <p className="text-[11px] font-mono text-[#5E6963] truncate max-w-[280px]">
                      {selectedScene.id}
                    </p>
                  </div>
                  <span className="px-2 py-1 rounded bg-[#FFFFFF] border border-[#D9DDD8] text-[11px] font-mono text-[#16201B]">
                    {selectedScene.resolution_m}m
                  </span>
                </div>

                {/* Granule Metadata Grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded bg-[#FFFFFF] border border-[#D9DDD8]">
                    <span className="text-[11.5px] text-[#5E6963] block">Taken</span>
                    <span className="text-[12px] font-mono text-[#16201B] mt-0.5 block">
                      {getSceneFullDatetime(selectedScene)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded bg-[#FFFFFF] border border-[#D9DDD8]">
                    <span className="text-[11.5px] text-[#5E6963] block">Collection</span>
                    <span className="text-[12px] font-mono text-[#16201B] mt-0.5 block truncate">
                      {selectedScene.collection}
                    </span>
                  </div>
                  <div className="p-2.5 rounded bg-[#FFFFFF] border border-[#D9DDD8]">
                    <span className="text-[11.5px] text-[#5E6963] block">Cloud</span>
                    <span className="text-[12px] font-mono text-[#16201B] mt-0.5 block">
                      {selectedScene.cloud_cover !== null && selectedScene.cloud_cover !== undefined
                        ? `${selectedScene.cloud_cover.toFixed(2)}%`
                        : 'N/A (SAR Microwave)'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded bg-[#FFFFFF] border border-[#D9DDD8]">
                    <span className="text-[11.5px] text-[#5E6963] block">Bands</span>
                    <span className="text-[12px] font-mono text-[#16201B] mt-0.5 block">
                      {(selectedScene.bands || []).length} available
                    </span>
                  </div>
                </div>

                {/* Available Spectral Channels */}
                <div>
                  <span className="text-[11px] font-medium text-[#16201B] block mb-1.5">
                    Bands
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {(selectedScene.bands || []).map(b => (
                      <span
                        key={b}
                        className="px-2 py-0.5 rounded bg-[#FFFFFF] border border-[#D9DDD8] text-[11.5px] font-mono text-[#3D4741]"
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Additional Properties Table */}
                {selectedScene.properties && Object.keys(selectedScene.properties).length > 0 && (
                  <div>
                    <span className="text-[11px] font-medium text-[#16201B] block mb-1.5">
                      Scene metadata
                    </span>
                    <div className="rounded bg-[#FFFFFF] border border-[#D9DDD8] p-2.5 divide-y divide-[#D9DDD8] text-[11.5px] font-mono">
                      {Object.entries(selectedScene.properties).filter(([, v]) => typeof v !== "object").map(([k, v]) => (
                        <div key={k} className="py-1 flex justify-between gap-2">
                          <span className="text-[#5E6963] truncate">{k}:</span>
                          <span className="text-[#16201B] truncate text-right">
                            {typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : String(v)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Apply Button */}
                <div className="pt-2">
                  <button
                    onClick={() => handleApplyScene(selectedScene)}
                    className="w-full py-2.5 rounded bg-[#1E5A43] hover:bg-[#174A37] text-white font-medium text-xs flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    Apply Scene to Classification Workflow
                  </button>
                  <p className="text-[11.5px] text-center text-[#5E6963] mt-1.5">
                    Sets active sensor ({(selectedScene.collection || '').includes('landsat') ? 'Landsat 8/9' : 'Sentinel-2'}) and composite acquisition window.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-[#5E6963]">
                <p className="text-xs text-[#5E6963]">Select a scene from the list to view telemetry and band properties.</p>
              </div>
            )}
          </div>

        </div>

      </div>
    </div>
  );
}
