'use client';

import React from 'react';
import {
  Hand, Maximize2, Minimize2, Minus, Pentagon, Plus, Ruler, ScanSearch, SplitSquareVertical, Square, Spline, StickyNote, Trash2,
} from 'lucide-react';

export type MapTool = 'pan' | 'rect' | 'poly' | 'edit' | 'text' | 'measure' | 'notes' | 'transect' | 'spectral' | 'timeline' | 'swipe' | 'correct';

/** Every map tool, with its single-key shortcut. The toolbar shows some; search lists them all. */
export const MAP_TOOLS: Record<MapTool, { label: string; desc: string; key?: string; needsArea?: boolean }> = {
  pan: { label: 'Move the map', desc: 'Drag to look around.', key: 'V' },
  rect: { label: 'Draw a rectangle', desc: 'Click one corner, then the opposite one.', key: 'R' },
  poly: { label: 'Draw a shape', desc: 'Click each corner, then the first one again to finish.', key: 'P' },
  edit: { label: 'Adjust the outline', desc: 'Drag the corners of your area.', key: 'O', needsArea: true },
  measure: { label: 'Measure distance', desc: 'Click points along a line.', key: 'M' },
  transect: { label: 'Height profile', desc: 'Draw a line to see the ground along it.', key: 'E' },
  spectral: { label: 'Inspect a pixel', desc: 'Click to read its ten Sentinel-2 bands.', key: 'I' },
  timeline: { label: 'Five-year history of a spot', desc: 'Click to see how it changed since 2021.', key: 'H' },
  notes: { label: 'Add a note', desc: 'Click to pin an observation.', key: 'N' },
  text: { label: 'Add a text label', desc: 'Click the map and type.', key: 'T' },
  swipe: { label: 'Swipe between layers', desc: 'Drag a divider across two layers.', key: 'C' },
  correct: { label: 'Correct the map', desc: 'Click mislabelled spots and set the right class.', key: 'X' },
};

const GROUPS: { tool: MapTool; icon: React.ComponentType }[][] = [
  [{ tool: 'pan', icon: Hand }, { tool: 'rect', icon: Square }, { tool: 'poly', icon: Pentagon }, { tool: 'edit', icon: Spline }],
  [{ tool: 'measure', icon: Ruler }, { tool: 'spectral', icon: ScanSearch }, { tool: 'notes', icon: StickyNote }, { tool: 'swipe', icon: SplitSquareVertical }],
];

export function WorkstationToolstrip({ activeTool, hasArea, canSwipe, onTool, onClear }: {
  activeTool: MapTool;
  hasArea: boolean;
  canSwipe: boolean;
  onTool: (tool: MapTool) => void;
  onClear: () => void;
}) {
  return (
    <div className="toolstrip" role="toolbar" aria-label="Map tools">
      {GROUPS.map((group, i) => (
        <div key={i} className="toolstrip-group" data-tour={i === 0 ? 'draw' : undefined}>
          {group.map(({ tool, icon: Icon }) => {
            const t = MAP_TOOLS[tool];
            return (
              <button
                key={tool}
                type="button"
                className={`t ${activeTool === tool ? 'active' : ''}`}
                aria-label={t.label}
                aria-pressed={activeTool === tool}
                disabled={(t.needsArea && !hasArea) || (tool === 'swipe' && !canSwipe)}
                onClick={() => onTool(tool)}
              >
                <Icon />
                <span className="tool-tip">
                  <span className="tool-tip-title">{t.label}{t.key && <kbd>{t.key}</kbd>}</span>
                  <span className="tool-tip-desc">{t.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      ))}
      {hasArea && (
        <div className="toolstrip-group">
          <button type="button" className="t danger" aria-label="Clear the area" onClick={onClear}>
            <Trash2 />
            <span className="tool-tip"><span className="tool-tip-title">Clear the area</span><span className="tool-tip-desc">Removes the outline and its results.</span></span>
          </button>
        </div>
      )}
    </div>
  );
}

const send = (name: string) => window.dispatchEvent(new CustomEvent(name));

export function MapViewControls({ hasArea, isFullscreen, onToggleFullscreen }: { hasArea: boolean; isFullscreen: boolean; onToggleFullscreen: () => void }) {
  return (
    <div className="view-controls" role="group" aria-label="Map view">
      <button type="button" onClick={() => send('map-zoom-in')} aria-label="Zoom in" title="Zoom in (+)"><Plus /></button>
      <button type="button" onClick={() => send('map-zoom-out')} aria-label="Zoom out" title="Zoom out (−)"><Minus /></button>
      <button type="button" onClick={onToggleFullscreen} aria-label={isFullscreen ? 'Exit full screen' : 'Full screen map'} title={isFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}>
        {isFullscreen ? <Minimize2 /> : <Maximize2 />}
      </button>
      {hasArea && <button type="button" className="is-text" onClick={() => send('map-fit-area')} title="Bring your area back to the centre (0)">Centre</button>}
    </div>
  );
}
