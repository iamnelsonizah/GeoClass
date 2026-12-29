'use client';

import React, { useState, useEffect } from 'react';
import { LULC_COLORS, LULC_CLASS_NAMES } from './types';

interface CustomTrainingModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeData: any | null;
  onApplyTrainingData: (data: any | null) => void;
}

const CLASS_NAME_MAP: Record<string, string> = {
  water: 'Water',
  lake: 'Water',
  river: 'Water',
  forest: 'Forest',
  trees: 'Forest',
  woodland: 'Forest',
  grass: 'Grass',
  vegetation: 'Grass',
  wetland: 'Wetland',
  swamp: 'Wetland',
  crops: 'Agriculture',
  cropland: 'Agriculture',
  agriculture: 'Agriculture',
  shrub: 'Shrub',
  scrub: 'Shrub',
  built: 'Urban',
  'built-up': 'Urban',
  building: 'Urban',
  urban: 'Urban',
  bare: 'Bare Land',
  'bare land': 'Bare Land',
  sand: 'Bare Land',
  ice: 'Snow/Ice',
  snow: 'Snow/Ice',
};

export default function CustomTrainingModal({
  isOpen,
  onClose,
  activeData,
  onApplyTrainingData,
}: CustomTrainingModalProps) {
  const [parsedData, setParsedData] = useState<any | null>(activeData);
  const [fileName, setFileName] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Close on Escape key press (declared before any early return to keep hook order stable)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const parseGeoJSONContent = (content: string, name: string) => {
    try {
      const json = JSON.parse(content);
      const features = json.type === 'FeatureCollection' ? json.features : json.type === 'Feature' ? [json] : [];
      if (!features || features.length === 0) {
        setErrorMsg('No valid GeoJSON features found in file.');
        return;
      }

      setParsedData(json);
      setFileName(name);
      setErrorMsg(null);
    } catch (e: any) {
      setErrorMsg(`Failed to parse JSON: ${e.message}`);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      parseGeoJSONContent(evt.target?.result as string, file.name);
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        parseGeoJSONContent(evt.target?.result as string, file.name);
      };
      reader.readAsText(file);
    }
  };

  // Inspect summary of parsed data
  const summary = (() => {
    if (!parsedData) return null;
    const features = parsedData.type === 'FeatureCollection' ? parsedData.features : [parsedData];
    const classCounts: Record<string, number> = {};
    let pointCount = 0;
    let polyCount = 0;

    features.forEach((f: any) => {
      const geomType = f?.geometry?.type;
      if (geomType === 'Point') pointCount++;
      else if (geomType === 'Polygon' || geomType === 'MultiPolygon') polyCount++;

      const props = f?.properties || {};
      let label = props.label ?? props.class_id ?? props.class ?? props.target ?? props.class_name;
      let standardName = 'Unknown';

      if (typeof label === 'number' && label >= 0 && label < LULC_CLASS_NAMES.length) {
        standardName = LULC_CLASS_NAMES[label];
      } else if (typeof label === 'string') {
        const clean = label.toLowerCase().trim();
        standardName = CLASS_NAME_MAP[clean] || (clean.charAt(0).toUpperCase() + clean.slice(1));
      }

      classCounts[standardName] = (classCounts[standardName] || 0) + 1;
    });

    return {
      total: features.length,
      points: pointCount,
      polygons: polyCount,
      classCounts,
    };
  })();

  const handleSave = () => {
    onApplyTrainingData(parsedData);
    onClose();
  };

  const handleClear = () => {
    setParsedData(null);
    setFileName('');
    onApplyTrainingData(null);
  };

  return (
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-[#FFFFFF] border border-[#D9DDD8] rounded-md shadow-lg overflow-hidden flex flex-col font-sans relative z-10 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#F4F5F3] border-b border-[#D9DDD8] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-[#16201B]">
              User Custom Training Ground-Truth
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-[#5E6963] hover:text-[#16201B] font-mono text-sm px-1.5 py-0.5 rounded hover:bg-[#E9ECE8]"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          <p className="text-xs text-[#5E6963] leading-relaxed">
            Upload custom ground-truth field points or delineated polygons (GeoJSON).
            These samples will directly train the Google Earth Engine Random Forest / SVM classifiers
            with your field-verified ground truth instead of automated Dynamic World labels.
          </p>

          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded p-5 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#1E5A43] bg-[#E3EEE8]/50'
                : 'border-[#D9DDD8] bg-[#FFFFFF] hover:bg-[#F4F5F3]'
            }`}
          >
            <input
              type="file"
              accept=".geojson,.json"
              onChange={handleFileUpload}
              className="hidden"
              id="custom-training-input"
            />
            <label htmlFor="custom-training-input" className="cursor-pointer block space-y-1">
              <div className="text-xs font-semibold text-[#16201B]">
                Drop .geojson / .json file here, or <span className="text-[#1E5A43] underline">browse</span>
              </div>
              <div className="text-[11px] text-[#5E6963]">
                Supports Points, Polygons, and MultiPolygons with class attributes
              </div>
            </label>
          </div>

          {/* Error notice */}
          {errorMsg && (
            <div className="p-3 bg-[#FBEBEA] border border-[#A84E42]/30 rounded text-xs text-[#A84E42]">
              {errorMsg}
            </div>
          )}

          {/* Summary Preview */}
          {summary && (
            <div className="bg-[#F4F5F3] border border-[#D9DDD8] rounded p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[#16201B] border-b border-[#D9DDD8] pb-2">
                <span>Dataset Overview {fileName && `(${fileName})`}</span>
                <span className="font-mono text-[#1E5A43] font-bold">{summary.total} Total Samples</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div className="bg-[#FFFFFF] p-2 rounded border border-[#D9DDD8]">
                  <span className="text-[#5E6963] block text-[11.5px]">Points</span>
                  <span className="text-[#16201B] font-bold text-sm">{summary.points}</span>
                </div>
                <div className="bg-[#FFFFFF] p-2 rounded border border-[#D9DDD8]">
                  <span className="text-[#5E6963] block text-[11.5px]">Polygons</span>
                  <span className="text-[#16201B] font-bold text-sm">{summary.polygons}</span>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="text-[11.5px] font-bold text-[#5E6963]">
                  Class Composition:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {Object.entries(summary.classCounts).map(([cls, count]) => (
                    <div
                      key={cls}
                      className="flex items-center justify-between p-1.5 bg-[#FFFFFF] border border-[#D9DDD8] rounded text-xs"
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: LULC_COLORS[cls] || '#8CA0AA' }}
                        />
                        <span className="truncate text-[#16201B] font-medium">{cls}</span>
                      </div>
                      <span className="font-mono font-bold text-[#5E6963] ml-1">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Format Guide */}
          <div className="text-[11px] text-[#5E6963] bg-[#FFFFFF] border border-[#D9DDD8] p-3 rounded space-y-1">
            <span className="font-bold text-[#16201B] block">What the file needs</span>
            <p>
              Each feature must have either a numeric <code className="bg-[#E9ECE8] px-1 rounded">label</code> (0-8)
              or string <code className="bg-[#E9ECE8] px-1 rounded">class_name</code> (e.g. &quot;Water&quot;, &quot;Forest&quot;, &quot;Urban&quot;, &quot;Agriculture&quot;)
              in its properties.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#F4F5F3] border-t border-[#D9DDD8] flex items-center justify-between">
          <div>
            {parsedData && (
              <button
                onClick={handleClear}
                className="text-xs text-[#A84E42] hover:underline font-mono"
              >
                Clear Data
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-xs text-[#5E6963] hover:bg-[#E9ECE8] rounded border border-[#D9DDD8]"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={!parsedData}
              className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors ${
                parsedData
                  ? 'bg-[#1E5A43] text-white hover:bg-[#174A37]'
                  : 'bg-[#D9DDD8] text-[#5E6963] cursor-not-allowed'
              }`}
            >
              Apply Ground-Truth
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
