'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

export interface LayerRow {
  key: string;
  label: string;
  sub: string;
  thumbnail: string;
  hasUrl: boolean;
}

export default function LayersPanel({
  hasArea, layers, activeLayer, onSelect, loaderFor, opacity, onOpacity, buildingCount, showBuildings, onToggleBuildings,
}: {
  hasArea: boolean;
  layers: LayerRow[];
  activeLayer: string;
  onSelect: (key: string) => void;
  loaderFor: (key: string) => { run: () => void; busy: boolean };
  opacity: number;
  onOpacity: (v: number) => void;
  buildingCount: number | null;
  showBuildings: boolean;
  onToggleBuildings: () => void;
}) {
  return (
    <>
      <div className="panel-section">
        <label className="flex items-center justify-between text-[12px] text-[#5E6963]" htmlFor="layer-opacity">
          <span>Layer opacity</span>
          <span className="tabular-nums text-[#16201B]">{Math.round(opacity * 100)}%</span>
        </label>
        <input id="layer-opacity" type="range" min="10" max="100" value={Math.round(opacity * 100)} onChange={(e) => onOpacity(Number(e.target.value) / 100)} className="mt-2 w-full cursor-pointer" />
        {buildingCount !== null && (
          <button type="button" role="switch" aria-checked={showBuildings} onClick={onToggleBuildings} className="gc-switch mt-2">
            <span>Building outlines</span><i aria-hidden="true" />
          </button>
        )}
      </div>
      {!hasArea && <p className="panel-text px-4 pt-3">Draw an area on the map to load these layers.</p>}
      <ul className="layer-list">
        <li>
          <button type="button" className="layer-item" aria-pressed={activeLayer === 'none'} onClick={() => onSelect('none')}>
            <img src="/layer-thumbnails/base_map.png" alt="" />
            <span className="layer-item-text"><b>Base map only</b><small>No overlay</small></span>
          </button>
        </li>
        {layers.map((layer) => {
          const on = activeLayer === layer.key && layer.hasUrl;
          const loader = loaderFor(layer.key);
          return (
            <li key={layer.key}>
              <button type="button" className="layer-item" aria-pressed={on} disabled={!layer.hasUrl} onClick={() => onSelect(layer.key)}>
                <img src={layer.thumbnail} alt="" />
                <span className="layer-item-text"><b>{layer.label}</b><small>{layer.sub}</small></span>
              </button>
              {!layer.hasUrl && hasArea && (
                <button type="button" className="layer-load" onClick={loader.run} disabled={loader.busy} aria-label={`Load ${layer.label}`}>
                  {loader.busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Load'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
