'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { MapContainer, TileLayer, LayersControl, LayerGroup, useMap } from 'react-leaflet';
import L from 'leaflet';
import '@/lib/tileRetry';
import CorrectionTool from './workstation/CorrectionTool';
import { CONFIDENCE_RAMP } from './workstation/ResultsPanel';
import type { Correction } from './workstation/types';
import '@geoman-io/leaflet-geoman-free';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  CartesianGrid,
} from 'recharts';

// Set up default icon paths to avoid missing icon errors in Next.js
if (typeof window !== 'undefined') {
  delete (L.Icon.Default.prototype as any)._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
    iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
    shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  });
}

// Class color settings matching the backend
export const LULC_CLASSES = [
  { name: 'Water', color: '#419BDF' },
  { name: 'Forest', color: '#397D49' },
  { name: 'Grass', color: '#88B053' },
  { name: 'Wetland', color: '#7A87C6' },
  { name: 'Agriculture', color: '#E49635' },
  { name: 'Shrub', color: '#DFC35A' },
  { name: 'Urban', color: '#C4281B' },
  { name: 'Bare Land', color: '#A59B8F' },
  { name: 'Snow/Ice', color: '#B39FE1' }
];

// Layer metadata for contextual legend
const LAYER_INFO: Record<string, { title: string; description: string; bands?: { label: string; color: string }[] }> = {
  true_color: {
    title: 'True color',
    description: 'Natural color composite using B4 (Red), B3 (Green), B2 (Blue)',
    bands: [
      { label: 'B4 - Red', color: '#ef4444' },
      { label: 'B3 - Green', color: '#22c55e' },
      { label: 'B2 - Blue', color: '#3b82f6' },
    ],
  },
  false_color: {
    title: 'False color',
    description: 'Infrared composite: B8 (NIR), B4 (Red), B3 (Green). Vegetation appears bright red.',
    bands: [
      { label: 'B8 - Near-IR', color: '#dc2626' },
      { label: 'B4 - Red', color: '#16a34a' },
      { label: 'B3 - Green', color: '#2563eb' },
    ],
  },
  ndvi: {
    title: 'NDVI, vegetation',
    description: 'Normalized Difference Vegetation Index: (NIR - Red) / (NIR + Red)',
    bands: [
      { label: '< 0 - Water / Bare', color: '#a16207' },
      { label: '0 - 0.3 - Sparse', color: '#d4d4aa' },
      { label: '0.3 - 0.6 - Moderate', color: '#65a30d' },
      { label: '> 0.6 - Dense', color: '#166534' },
    ],
  },
  classified: {
    title: 'Land cover',
    description: 'The classifier’s answer for each pixel',
  },
  landsat_true_color: {
    title: 'Landsat true color',
    description: 'Natural visible spectrum composite using Landsat 8/9 OLI Collection 2 Level 2 Surface Reflectance (Red: SR_B4, Green: SR_B3, Blue: SR_B2 at 30m GSD).',
  },
  landsat_false_color: {
    title: 'Landsat false color',
    description: 'False color infrared composite highlighting vegetation moisture and land boundaries (SWIR 1: SR_B6, NIR: SR_B5, Red: SR_B4 at 30m GSD).',
  },
  landsat_ndvi: {
    title: 'Landsat NDVI',
    description: 'Normalized Difference Vegetation Index: (SR_B5 - SR_B4) / (SR_B5 + SR_B4)',
    bands: [
      { label: '< 0 - Water / Bare', color: '#a16207' },
      { label: '0 - 0.3 - Sparse', color: '#d4d4aa' },
      { label: '0.3 - 0.6 - Moderate', color: '#65a30d' },
      { label: '> 0.6 - Dense', color: '#166534' },
    ],
  },
  slope: {
    title: 'Topographic Slope Stability',
    description: 'Copernicus 30m terrain slope classification (degrees):',
    bands: [
      { label: '0-5° (Flat / Basin)', color: '#2ecc71' },
      { label: '5-15° (Gentle / Stable)', color: '#f1c40f' },
      { label: '15-25° (Moderate / Runoff)', color: '#e67e22' },
      { label: '25-35° (Steep / Erosion)', color: '#e74c3c' },
      { label: '>35° (Cliff / Critical Hazard)', color: '#8e44ad' },
    ],
  },
  elevation: {
    title: 'Digital Elevation Model (DEM)',
    description: 'Copernicus 30m continuous surface elevation above sea level:',
    bands: [
      { label: 'Lowlands', color: '#006633' },
      { label: 'Midlands', color: '#ffff99' },
      { label: 'Highlands', color: '#cc9966' },
      { label: 'Summits / Peaks', color: '#ffffff' },
    ],
  },
  hillshade: {
    title: 'Terrain Hillshade Relief',
    description: 'Illuminated 3D shaded relief model (azimuth 315°, sun altitude 45°)',
  },
  ndbi: {
    title: 'NDBI (Built-Up Index)',
    description: 'Separates impervious urban concrete, asphalt, and quarry rock:',
    bands: [
      { label: 'Vegetation / Water (< 0.0)', color: '#2c3e50' },
      { label: 'Moderate / Transition (0.0 to 0.1)', color: '#f39c12' },
      { label: 'Dense Built-Up / Quarry (> 0.1)', color: '#c0392b' },
    ],
  },
  mndwi: {
    title: 'MNDWI (Modified Water Index)',
    description: 'Suppresses built-up noise while isolating water bodies:',
    bands: [
      { label: 'Dry Land / Soil (< 0.0)', color: '#d73027' },
      { label: 'Wetlands / Turbid (0.0 to 0.1)', color: '#91cf60' },
      { label: 'Open Water / Reservoirs (> 0.1)', color: '#053061' },
    ],
  },
  nbr: {
    title: 'NBR (Burn Ratio & Severity)',
    description: 'Highlights wildfire burn scars, canopy dieback, and clearing:',
    bands: [
      { label: 'High Severity / Burn Scar (< -0.1)', color: '#67001f' },
      { label: 'Moderate Severity (-0.1 to 0.1)', color: '#f4a582' },
      { label: 'Low Severity / Regrowth (0.1 to 0.27)', color: '#92c5de' },
      { label: 'Unburned / Healthy Canopy (≥ 0.27)', color: '#2166ac' },
    ],
  },
  sar: {
    title: 'Sentinel-1 C-Band SAR Backscatter',
    description: 'Cloud-penetrating radar backscatter composite: R: VV (-20 to 0 dB), G: VH (-25 to -5 dB), B: VV/VH ratio (0 to 15 dB). Volume scattering appears bright green, rough urban surfaces appear yellow/white, and specular water appears dark blue/black.',
    bands: [
      { label: 'VV - Co-polarization (dB)', color: '#ef4444' },
      { label: 'VH - Cross-polarization (dB)', color: '#22c55e' },
      { label: 'VV/VH - Cross Ratio (dB)', color: '#3b82f6' },
    ],
  },
  change_year: {
    title: 'Disturbance Onset Year (LandTrendr)',
    description: 'Multi-temporal trajectory break year detecting canopy loss and vegetation decline:',
    bands: [
      { label: '2020 Onset', color: '#F59E0B' },
      { label: '2021 Onset', color: '#E49635' },
      { label: '2022 Onset', color: '#DFC35A' },
      { label: '2023 Onset', color: '#EA580C' },
      { label: '2024 Onset', color: '#C4281B' },
    ],
  },
  change_magnitude: {
    title: 'Disturbance Severity Magnitude',
    description: 'Trajectory break intensity measuring relative index drop from baseline:',
    bands: [
      { label: 'Moderate Loss (0.15 - 0.25)', color: '#FBBF24' },
      { label: 'Severe Loss (0.25 - 0.40)', color: '#EF4444' },
      { label: 'Critical Canopy Removal (> 0.40)', color: '#7F1D1D' },
    ],
  },
  climate_temp: {
    title: 'ERA5-Land 2m Temperature Reanalysis',
    description: 'ECMWF ERA5-Land monthly surface air temperature (°C):',
    bands: [
      { label: '< 0°C (Freezing)', color: '#000080' },
      { label: '15°C (Temperate)', color: '#00ffff' },
      { label: '25°C (Warm)', color: '#ffff00' },
      { label: '> 35°C (Extreme Heat)', color: '#800000' },
    ],
  },
  climate_precip: {
    title: 'ERA5-Land Total Precipitation Sum',
    description: 'ECMWF ERA5-Land cumulative precipitation reanalysis (mm):',
    bands: [
      { label: '0-50 mm (Arid)', color: '#ffffff' },
      { label: '100-300 mm (Moderate)', color: '#99ccff' },
      { label: '500-1000 mm (Heavy)', color: '#0066cc' },
      { label: '> 1500 mm (Very Heavy)', color: '#000066' },
    ],
  },
  climate_soil: {
    title: 'ERA5-Land Volumetric Soil Moisture',
    description: 'ECMWF ERA5-Land root-zone soil water layer 1 (0-7cm, m³/m³):',
    bands: [
      { label: '< 0.10 m³/m³ (Dry)', color: '#ffffe5' },
      { label: '0.20-0.30 m³/m³ (Moist)', color: '#78c679' },
      { label: '> 0.40 m³/m³ (Saturated)', color: '#006837' },
    ],
  },
};


import { DraggableContainer } from './DraggableContainer';

interface MapComponentProps {
  onAOIDrawn: (coords: number[][]) => void;
  aoiCoords?: number[][];
  trueColorUrl?: string;
  falseColorUrl?: string;
  ndviUrl?: string;
  classifiedUrl?: string;
  slopeUrl?: string;
  elevationUrl?: string;
  hillshadeUrl?: string;
  ndbiUrl?: string;
  mndwiUrl?: string;
  nbrUrl?: string;
  sarUrl?: string;
  landsatTrueColorUrl?: string;
  landsatFalseColorUrl?: string;
  landsatNdviUrl?: string;
  changeYearUrl?: string;
  changeMagnitudeUrl?: string;
  climateTempUrl?: string;
  climatePrecipUrl?: string;
  climateSoilUrl?: string;
  opacity: number;
  activeLayer: 'none' | 'true_color' | 'false_color' | 'ndvi' | 'classified' | 'slope' | 'elevation' | 'hillshade' | 'ndbi' | 'mndwi' | 'nbr' | 'sar' | 'change_year' | 'change_magnitude' | 'landsat_true_color' | 'landsat_false_color' | 'landsat_ndvi' | 'climate_temp' | 'climate_precip' | 'climate_soil';
  mapCenter: [number, number];
  mapZoom: number;
  searchLocation?: SearchLocation | null;
  onSetAOIAtPoint?: (lat: number, lng: number) => void;
  confidenceVisible?: boolean;
  /** Earth Engine tiles of the classifier's per-pixel confidence */
  confidenceUrl?: string;
  measurementMode?: boolean;
  noteMode?: boolean;
  notes?: MapNote[];
  onNoteAdd?: (lat: number, lng: number) => void;
  swipeActive?: boolean;
  onSwipeActiveChange?: (active: boolean) => void;
  correctMode?: boolean;
  corrections?: Correction[];
  onCorrectionAdd?: (c: Correction) => void;
  spectralInspectorMode?: boolean;
  onSpectralInspectorClick?: (lat: number, lng: number) => void;
  inspectedSpectralCoord?: { lat: number; lng: number } | null;
  timelineMode?: boolean;
  onTimelineClick?: (lat: number, lng: number) => void;
  inspectedTimelineCoord?: { lat: number; lng: number } | null;
  buildingFootprintsGeoJSON?: any;
  showBuildings?: boolean;
  transectMode?: boolean;
  onTransectDrawn?: (coords: number[][], startLocation?: string, endLocation?: string) => void;
  elevationProfileData?: any;
  onClearElevationProfile?: () => void;
  onCursorMove?: (coords: { lat: number; lng: number } | null) => void;
}

interface MapNote {
  id: string;
  title: string;
  body: string;
  lat: number;
  lng: number;
}

interface SearchLocation {
  label: string;
  shortLabel: string;
  lat: number;
  lng: number;
}

// ───────────────────────────────── Draw Control ─────────────────────────────────
// ───────────────────────────────── Unified Draw & Boundary Control ─────────────────────────────────
// Survey yellow, outline only: readable over imagery and never confused with a land cover class
const AOI_STYLE: L.PathOptions = {
  color: '#FFD400',
  weight: 2.5,
  fillColor: '#FFD400',
  fillOpacity: 0.03,
  pane: 'overlayPane',
  className: 'aoi-outline',
};

function DrawControl({
  coords,
  onAOIDrawn,
}: {
  coords: number[][];
  onAOIDrawn: (coords: number[][]) => void;
}) {
  const map = useMap();
  const drawnLayerRef = useRef<L.Layer | null>(null);
  const isInternalUpdate = useRef(false);

  // Synchronize external coords (from presets, GeoJSON upload, or SAM smart-select) with the single map layer
  useEffect(() => {
    if (!map) return;

    // If change was caused by user dragging or editing this layer via Geoman, skip recreating
    if (isInternalUpdate.current) {
      isInternalUpdate.current = false;
      return;
    }

    if (coords && coords.length > 2) {
      const latLngs = coords.map(c => [c[1], c[0]] as [number, number]);

      if (drawnLayerRef.current) {
        if ('setLatLngs' in drawnLayerRef.current) {
          (drawnLayerRef.current as L.Polygon).setLatLngs(latLngs);
          if ('bringToFront' in drawnLayerRef.current) {
            (drawnLayerRef.current as any).bringToFront();
          }
          return;
        } else {
          map.removeLayer(drawnLayerRef.current);
          drawnLayerRef.current = null;
        }
      }

      // Create single persistent boundary polygon
      const poly = L.polygon(latLngs, {
        ...AOI_STYLE,
      });
      poly.addTo(map);
      drawnLayerRef.current = poly;
      poly.bringToFront();
    } else {
      if (drawnLayerRef.current) {
        map.removeLayer(drawnLayerRef.current);
        drawnLayerRef.current = null;
      }
    }
  }, [map, coords]);

  // Keep single boundary visible above newly added raster or satellite layers
  useEffect(() => {
    if (!map) return;
    const bringFront = () => {
      if (drawnLayerRef.current && 'bringToFront' in drawnLayerRef.current) {
        (drawnLayerRef.current as any).bringToFront();
      }
    };
    map.on('layeradd', bringFront);
    return () => {
      map.off('layeradd', bringFront);
    };
  }, [map]);

  useEffect(() => {
    if (!map) return;

    // Set styling for drawn polygons and bounding boxes
    map.pm.setPathOptions({
      ...AOI_STYLE,
    });

    const updateDrawnCoords = (layer: any) => {
      if (!layer) return;
      try {
        const geojson = layer.toGeoJSON();
        if (geojson?.geometry?.coordinates?.[0]) {
          const newCoords = geojson.geometry.coordinates[0] as number[][];
          isInternalUpdate.current = true;
          onAOIDrawn(newCoords);
        }
      } catch (err) {
        console.error("Failed to extract edited coords:", err);
      }
    };

    map.on('pm:create', (e: any) => {
      const { layer, shape } = e;
      if (shape === 'Text') {
        return;
      }
      if (drawnLayerRef.current && drawnLayerRef.current !== layer) {
        map.removeLayer(drawnLayerRef.current);
      }
      drawnLayerRef.current = layer;

      updateDrawnCoords(layer);
    });

    map.on('pm:remove', (e: any) => {
      if (drawnLayerRef.current === e.layer) {
        drawnLayerRef.current = null;
        onAOIDrawn([]);
      }
    });

    map.on('pm:dragstart', () => {
      isInternalUpdate.current = true;
    });

    map.on('pm:rotatestart', () => {
      isInternalUpdate.current = true;
    });

    map.on('pm:edit', (e: any) => {
      isInternalUpdate.current = true;
      updateDrawnCoords(e.layer || drawnLayerRef.current);
    });

    map.on('pm:dragend', (e: any) => {
      isInternalUpdate.current = true;
      updateDrawnCoords(e.layer || drawnLayerRef.current);
    });

    map.on('pm:rotateend', (e: any) => {
      isInternalUpdate.current = true;
      updateDrawnCoords(e.layer || drawnLayerRef.current);
    });

    const onDrawRect = () => {
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRotateMode();
      map.pm.enableDraw('Rectangle');
    };

    const onDrawPoly = () => {
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRotateMode();
      map.pm.enableDraw('Polygon');
    };

    const onDrawText = () => {
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRotateMode();
      map.pm.enableDraw('Text');
    };

    const onToggleEdit = () => {
      map.pm.disableDraw();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRotateMode();
      map.pm.toggleGlobalEditMode();
    };

    const onToggleDrag = () => {
      map.pm.disableDraw();
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalRotateMode();
      map.pm.toggleGlobalDragMode();
    };

    const onToggleRotate = () => {
      map.pm.disableDraw();
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.toggleGlobalRotateMode();
    };

    const onPan = () => {
      map.pm.disableDraw();
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRotateMode();
    };

    const onClear = () => {
      map.pm.disableDraw();
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRotateMode();
      if (drawnLayerRef.current) {
        map.removeLayer(drawnLayerRef.current);
        drawnLayerRef.current = null;
      }
      onAOIDrawn([]);
    };

    window.addEventListener('map-tool-rectangle', onDrawRect);
    window.addEventListener('map-tool-polygon', onDrawPoly);
    window.addEventListener('map-tool-text', onDrawText);
    window.addEventListener('map-tool-edit', onToggleEdit);
    window.addEventListener('map-tool-drag', onToggleDrag);
    window.addEventListener('map-tool-rotate', onToggleRotate);
    window.addEventListener('map-tool-pan', onPan);
    window.addEventListener('map-tool-clear', onClear);

    return () => {
      map.pm.disableDraw();
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRotateMode();
      map.off('pm:create');
      map.off('pm:remove');
      map.off('pm:dragstart');
      map.off('pm:rotatestart');
      map.off('pm:edit');
      map.off('pm:dragend');
      map.off('pm:rotateend');
      window.removeEventListener('map-tool-rectangle', onDrawRect);
      window.removeEventListener('map-tool-polygon', onDrawPoly);
      window.removeEventListener('map-tool-text', onDrawText);
      window.removeEventListener('map-tool-edit', onToggleEdit);
      window.removeEventListener('map-tool-drag', onToggleDrag);
      window.removeEventListener('map-tool-rotate', onToggleRotate);
      window.removeEventListener('map-tool-pan', onPan);
      window.removeEventListener('map-tool-clear', onClear);
    };
  }, [map, onAOIDrawn]);

  return null;
}

// ─────────────────────────── Map Controller (zoom/pan) ──────────────────────────
// Keeps the study area centred in whatever part of the map is visible: when the area changes, when a
// panel opens or closes, and when an analysis finishes. Once the user moves the map themselves we
// leave it alone until the next new area or an explicit "centre" request.
function MapController({ center, zoom, coords }: { center: [number, number]; zoom: number; coords: number[][] }) {
  const map = useMap();
  const coordsRef = useRef(coords);
  const userMoved = useRef(false);
  const lastCoordsKey = useRef('');
  const lastView = useRef({ center, zoom });
  const mountedAt = useRef(0);
  useEffect(() => { mountedAt.current = performance.now(); }, []);

  const fitArea = useCallback((animate: boolean) => {
    const pts = coordsRef.current;
    if (pts.length < 3) return false;
    const size = map.getSize();
    if (size.x < 40 || size.y < 40) return false;
    // Same padding on opposite sides, so the area sits in the true centre and clears the toolbars
    const padX = Math.min(72, size.x * 0.1);
    const padY = Math.min(84, size.y * 0.15);
    const bounds = L.latLngBounds(pts.map(c => [c[1], c[0]] as [number, number]));
    map.fitBounds(bounds, { padding: [padX, padY], maxZoom: 17, animate });
    userMoved.current = false;
    return true;
  }, [map]);

  useEffect(() => {
    coordsRef.current = coords;
    const key = coords.length > 2 ? JSON.stringify(coords) : '';
    const areaChanged = key !== lastCoordsKey.current;
    lastCoordsKey.current = key;

    if (areaChanged && key) {
      const pm = map.pm;
      const editing = pm.globalEditModeEnabled() || pm.globalDragModeEnabled() || pm.globalRotateModeEnabled();
      const bounds = L.latLngBounds(coords.map(c => [c[1], c[0]] as [number, number]));
      // While a corner is being adjusted the map stays still unless the area has left the view
      if (!editing || !map.getBounds().contains(bounds)) {
        // An area restored on opening the page is simply there; later ones are flown to
        fitArea(performance.now() - mountedAt.current > 2000);
      }
      lastView.current = { center, zoom };
      return;
    }
    const previous = lastView.current;
    lastView.current = { center, zoom };
    if (areaChanged || (previous.center === center && previous.zoom === zoom)) return;
    map.setView(center, zoom);
    userMoved.current = true;
  }, [map, center, zoom, coords, fitArea]);

  useEffect(() => {
    const container = map.getContainer();
    const markMoved = () => { userMoved.current = true; };

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      if (!userMoved.current) fitArea(false);
    });
    resizeObserver.observe(container);
    map.on('dragstart', markMoved);
    container.addEventListener('wheel', markMoved, { passive: true });
    container.addEventListener('dblclick', markMoved);

    return () => {
      resizeObserver.disconnect();
      map.off('dragstart', markMoved);
      container.removeEventListener('wheel', markMoved);
      container.removeEventListener('dblclick', markMoved);
    };
  }, [map, fitArea]);

  useEffect(() => {
    // detail.force: the user asked for it. Otherwise only when they have not moved the map.
    const onFit = (e: Event) => {
      const force = (e as CustomEvent).detail?.force ?? true;
      if (force || !userMoved.current) fitArea(true);
    };
    window.addEventListener('map-fit-area', onFit);
    return () => window.removeEventListener('map-fit-area', onFit);
  }, [fitArea]);

  useEffect(() => {
    const handleZoomIn = () => { userMoved.current = true; map.zoomIn(); };
    const handleZoomOut = () => { userMoved.current = true; map.zoomOut(); };

    window.addEventListener('map-zoom-in', handleZoomIn);
    window.addEventListener('map-zoom-out', handleZoomOut);

    return () => {
      window.removeEventListener('map-zoom-in', handleZoomIn);
      window.removeEventListener('map-zoom-out', handleZoomOut);
    };
  }, [map]);

  return null;
}

// ──────────────────────────── Coordinate Tracker ────────────────────────────────
// Tracks live mouse position over map and emits lat/lng coordinates to parent
function CoordinateTracker({ onCursorMove }: { onCursorMove?: (coords: { lat: number; lng: number } | null) => void }) {
  const map = useMap();

  useEffect(() => {
    if (!onCursorMove) return;

    const onMouseMove = (e: L.LeafletMouseEvent) => {
      onCursorMove({ lat: e.latlng.lat, lng: e.latlng.lng });
    };

    const onMouseOut = () => {
      onCursorMove(null);
    };

    map.on('mousemove', onMouseMove);
    map.on('mouseout', onMouseOut);

    return () => {
      map.off('mousemove', onMouseMove);
      map.off('mouseout', onMouseOut);
    };
  }, [map, onCursorMove]);

  return null;
}

// ─────────────────────────────── Scale Bar ──────────────────────────────────────
// Custom cartographic scale bar with upward ticks and dynamic ground distance (matches GIS workstation standard)
function ScaleBar() {
  const map = useMap();
  const controlRef = useRef<L.Control | null>(null);

  useEffect(() => {
    const CustomScaleControl = L.Control.extend({
      options: {
        position: 'bottomright' as L.ControlPosition,
      },
      onAdd() {
        const div = L.DomUtil.create('div', 'gc-carto-scale-control');
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        return div;
      },
    });

    const control = new CustomScaleControl();
    control.addTo(map);
    controlRef.current = control;

    const updateScale = () => {
      const container = control.getContainer();
      if (!container || !map) return;

      const size = map.getSize();
      if (size.x <= 0 || size.y <= 0) return;

      // Measure ground distance near the bottom of the viewport
      const y = Math.max(10, size.y - 40);
      const p1 = map.containerPointToLatLng([100, y]);
      const p2 = map.containerPointToLatLng([200, y]);
      const metersPerPixel = map.distance(p1, p2) / 100;
      if (!metersPerPixel || metersPerPixel <= 0 || !isFinite(metersPerPixel)) return;

      // Target scale bar width: ~160px
      const targetWidthPx = 160;
      const targetMeters = targetWidthPx * metersPerPixel;

      // Select clean cartographic rounded distance
      const pow10 = Math.pow(10, Math.floor(Math.log10(targetMeters)));
      const mult = targetMeters / pow10;
      let niceMultiplier = 1;
      if (mult >= 7.5) {
        niceMultiplier = 10;
      } else if (mult >= 3.5) {
        niceMultiplier = 5;
      } else if (mult >= 1.5) {
        niceMultiplier = 2;
      } else {
        niceMultiplier = 1;
      }
      const maxMeters = niceMultiplier * pow10;
      const widthPx = Math.max(50, Math.round(maxMeters / metersPerPixel));

      // Calculate ticks and labels matching cartographic standard (0, quarter, half, full)
      let ticks: { ratio: number; label: string }[] = [];
      if (maxMeters >= 1000) {
        const km = maxMeters / 1000;
        if (km % 2 === 0) {
          // e.g. 2, 20, 200 km: [0, 5, 10, 20 km]
          ticks = [
            { ratio: 0, label: '0' },
            { ratio: 0.25, label: `${km * 0.25}` },
            { ratio: 0.5, label: `${km * 0.5}` },
            { ratio: 1.0, label: `${km} km` },
          ];
        } else if (km % 5 === 0) {
          // e.g. 5, 50 km: [0, 1, 2, 5 km]
          ticks = [
            { ratio: 0, label: '0' },
            { ratio: 0.2, label: `${km * 0.2}` },
            { ratio: 0.4, label: `${km * 0.4}` },
            { ratio: 1.0, label: `${km} km` },
          ];
        } else {
          // e.g. 1, 10 km
          if (km === 1) {
            ticks = [
              { ratio: 0, label: '0' },
              { ratio: 0.25, label: '250' },
              { ratio: 0.5, label: '500' },
              { ratio: 1.0, label: '1000 m' },
            ];
          } else {
            ticks = [
              { ratio: 0, label: '0' },
              { ratio: 0.25, label: `${km * 0.25}` },
              { ratio: 0.5, label: `${km * 0.5}` },
              { ratio: 1.0, label: `${km} km` },
            ];
          }
        }
      } else {
        const m = maxMeters;
        if (m % 20 === 0) {
          ticks = [
            { ratio: 0, label: '0' },
            { ratio: 0.25, label: `${m * 0.25}` },
            { ratio: 0.5, label: `${m * 0.5}` },
            { ratio: 1.0, label: `${m} m` },
          ];
        } else if (m % 50 === 0 || m === 5) {
          ticks = [
            { ratio: 0, label: '0' },
            { ratio: 0.2, label: `${m * 0.2}` },
            { ratio: 0.4, label: `${m * 0.4}` },
            { ratio: 1.0, label: `${m} m` },
          ];
        } else {
          ticks = [
            { ratio: 0, label: '0' },
            { ratio: 0.25, label: `${m * 0.25}` },
            { ratio: 0.5, label: `${m * 0.5}` },
            { ratio: 1.0, label: `${m} m` },
          ];
        }
      }

      const padX = 18;
      const startX = padX;
      const endX = padX + widthPx;
      const svgWidth = endX + padX + 6;
      const svgHeight = 30;
      const baselineY = 22;
      const tickTop = 15; // 7px tick mark pointing up

      const tickLines = ticks
        .map((t) => {
          const x = Math.round(startX + t.ratio * widthPx);
          return `<line x1="${x}" y1="${baselineY}" x2="${x}" y2="${tickTop}" stroke="#16201B" stroke-width="1.6" stroke-linecap="butt" />`;
        })
        .join('');

      const tickLabels = ticks
        .map((t) => {
          const x = Math.round(startX + t.ratio * widthPx);
          return `<text x="${x}" y="${tickTop - 3}" text-anchor="middle" fill="#16201B" font-family="'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11.5px" font-weight="600" letter-spacing="-0.01em">${t.label}</text>`;
        })
        .join('');

      container.innerHTML = `
        <div style="pointer-events:none;user-select:none;background:rgba(250,249,245,0.94);border:1px solid #D9DDD8;border-radius:4px;padding:2px 0;">
          <svg width="${svgWidth}" height="${svgHeight}" style="display:block;">
            <line x1="${startX}" y1="${baselineY}" x2="${endX}" y2="${baselineY}" stroke="#16201B" stroke-width="1.6" stroke-linecap="butt" />
            ${tickLines}
            ${tickLabels}
          </svg>
        </div>
      `;
    };

    updateScale();
    map.on('zoomend moveend viewreset resize', updateScale);

    return () => {
      map.off('zoomend moveend viewreset resize', updateScale);
      if (controlRef.current) {
        map.removeControl(controlRef.current);
        controlRef.current = null;
      }
    };
  }, [map]);

  return null;
}

// ───────────────────────────── Swipe Comparison ─────────────────────────────────
// Side-by-side swipe slider to compare two tile layers by clipping left/right
function SwipeControl({ leftUrl, rightUrl, leftLabel, rightLabel, opacity }: {
  leftUrl: string;
  rightUrl: string;
  leftLabel: string;
  rightLabel: string;
  opacity: number;
}) {
  const map = useMap();
  const layers = useRef<L.TileLayer[]>([]);
  const [pos, setPos] = useState(50);
  const posRef = useRef(pos);

  const applyClip = useCallback(() => {
    // Tile containers move with the map pane, so the divider has to be converted to layer coordinates
    const nw = map.containerPointToLayerPoint([0, 0]);
    const se = map.containerPointToLayerPoint(map.getSize());
    const x = nw.x + (se.x - nw.x) * (posRef.current / 100);
    const box = (x0: number, x1: number) => `polygon(${x0}px ${nw.y}px, ${x1}px ${nw.y}px, ${x1}px ${se.y}px, ${x0}px ${se.y}px)`;
    const [left, right] = layers.current.map((l) => l.getContainer());
    if (left) left.style.clipPath = box(nw.x, x);
    if (right) right.style.clipPath = box(x, se.x);
  }, [map]);

  useEffect(() => {
    layers.current = [leftUrl, rightUrl].map((url) => L.tileLayer(url, { opacity, zIndex: 400 }).addTo(map));
    applyClip();
    map.on('move zoom resize', applyClip);
    return () => {
      map.off('move zoom resize', applyClip);
      layers.current.forEach((l) => l.remove());
    };
  }, [map, leftUrl, rightUrl, opacity, applyClip]);

  useEffect(() => { posRef.current = pos; applyClip(); }, [pos, applyClip]);

  const move = (pct: number) => setPos(Math.max(5, Math.min(95, pct)));

  return (
    <>
      <div
        className="swipe-divider"
        style={{ left: `${pos}%` }}
        role="slider"
        tabIndex={0}
        aria-label={`Divider between ${leftLabel} and ${rightLabel}`}
        aria-valuemin={5}
        aria-valuemax={95}
        aria-valuenow={Math.round(pos)}
        onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); map.dragging.disable(); }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const r = map.getContainer().getBoundingClientRect();
          move(((e.clientX - r.left) / r.width) * 100);
        }}
        onLostPointerCapture={() => map.dragging.enable()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); move(pos - 2); }
          if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); move(pos + 2); }
        }}
      />
      <span className="swipe-label" style={{ right: `calc(${100 - pos}% + 14px)` }}>{leftLabel}</span>
      <span className="swipe-label" style={{ left: `calc(${pos}% + 14px)` }}>{rightLabel}</span>
    </>
  );
}

function NotesLayer({
  notes,
  noteMode,
  onNoteAdd,
}: {
  notes: MapNote[];
  noteMode: boolean;
  onNoteAdd?: (lat: number, lng: number) => void;
}) {
  const map = useMap();
  const groupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (groupRef.current) {
      map.removeLayer(groupRef.current);
      groupRef.current = null;
    }

    const group = L.layerGroup();
    notes.forEach((note, index) => {
      const icon = L.divIcon({
        className: 'geo-note-marker',
        html: `<span>${index + 1}</span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([note.lat, note.lng], { icon, keyboard: false })
        .bindTooltip(`<strong>${note.title}</strong><br/>${note.body}`, {
          direction: 'top',
          opacity: 0.94,
          className: 'geo-note-tooltip',
        })
        .addTo(group);
    });

    group.addTo(map);
    groupRef.current = group;

    return () => {
      map.removeLayer(group);
      if (groupRef.current === group) groupRef.current = null;
    };
  }, [map, notes]);

  useEffect(() => {
    if (!noteMode || !onNoteAdd) return;

    const container = map.getContainer();
    container.classList.add('geo-note-mode');
    const handleClick = (e: L.LeafletMouseEvent) => {
      onNoteAdd(e.latlng.lat, e.latlng.lng);
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
      container.classList.remove('geo-note-mode');
    };
  }, [map, noteMode, onNoteAdd]);

  return null;
}

function formatMeasureDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

function MeasurementTool({ enabled }: { enabled: boolean }) {
  const map = useMap();
  const [points, setPoints] = useState<L.LatLng[]>([]);
  const [liveDistanceMeters, setLiveDistanceMeters] = useState<number | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const liveLayerRef = useRef<L.LayerGroup | null>(null);
  const controlRef = useRef<L.Control | null>(null);
  const pointsRef = useRef<L.LatLng[]>([]);
  const isFinishedRef = useRef(false);

  // Keep refs in sync with state for continuous real-time listeners
  useEffect(() => {
    pointsRef.current = points;
  }, [points]);

  useEffect(() => {
    isFinishedRef.current = isFinished;
  }, [isFinished]);

  const accumulatedDistanceMeters = points.reduce((total, point, index) => {
    if (index === 0) return total;
    return total + map.distance(points[index - 1], point);
  }, 0);

  // Handle map events: click, mousemove, dblclick
  useEffect(() => {
    if (!enabled) return;

    // Ensure Geoman drawing modes are disengaged so they don't capture clicks
    try {
      map.pm?.disableDraw?.();
      map.pm?.disableGlobalEditMode?.();
      map.pm?.disableGlobalDragMode?.();
      map.pm?.disableGlobalRotateMode?.();
    } catch {
      // ignore
    }

    const container = map.getContainer();
    container.classList.add('geo-measure-mode');

    // Create a live layer group for dynamic guide line and live tooltip
    const liveGroup = L.layerGroup().addTo(map);
    liveLayerRef.current = liveGroup;

    const handleMouseMove = (e: L.LeafletMouseEvent) => {
      if (isFinishedRef.current) {
        liveGroup.clearLayers();
        setLiveDistanceMeters(null);
        return;
      }

      const currentPoints = pointsRef.current;
      if (currentPoints.length === 0) {
        liveGroup.clearLayers();
        setLiveDistanceMeters(null);
        return;
      }

      liveGroup.clearLayers();
      const lastPoint = currentPoints[currentPoints.length - 1];
      const segDistance = map.distance(lastPoint, e.latlng);

      let totalAccumulated = 0;
      for (let i = 0; i < currentPoints.length - 1; i++) {
        totalAccumulated += map.distance(currentPoints[i], currentPoints[i + 1]);
      }
      const totalLive = totalAccumulated + segDistance;
      setLiveDistanceMeters(totalLive);

      // Draw dashed rubberband guide line from last point to cursor
      L.polyline([lastPoint, e.latlng], {
        color: '#e9c947',
        weight: 2.5,
        dashArray: '5 5',
        opacity: 0.9,
      }).addTo(liveGroup);

      // Add dynamic floating tooltip right at cursor position
      const tooltipContent = currentPoints.length === 1
        ? `Distance: ${formatMeasureDistance(segDistance)}`
        : `+${formatMeasureDistance(segDistance)} (Total: ${formatMeasureDistance(totalLive)})`;

      L.circleMarker(e.latlng, {
        radius: 4,
        color: '#e9c947',
        fillColor: '#e9c947',
        fillOpacity: 0.9,
        weight: 1,
        interactive: false,
      })
        .bindTooltip(tooltipContent, {
          permanent: true,
          direction: 'right',
          offset: [14, -8],
          className: 'geo-measure-cursor-tooltip',
        })
        .addTo(liveGroup);
    };

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (isFinishedRef.current) return;
      setPoints(prev => [...prev, e.latlng]);
      liveGroup.clearLayers();
      setLiveDistanceMeters(null);
    };

    const handleDblClick = (e: L.LeafletMouseEvent) => {
      L.DomEvent.stopPropagation(e);
      liveGroup.clearLayers();
      setLiveDistanceMeters(null);
      setIsFinished(true);
    };

    map.on('mousemove', handleMouseMove);
    map.on('click', handleClick);
    map.on('dblclick', handleDblClick);

    return () => {
      map.off('mousemove', handleMouseMove);
      map.off('click', handleClick);
      map.off('dblclick', handleDblClick);
      container.classList.remove('geo-measure-mode');

      if (liveLayerRef.current) {
        map.removeLayer(liveLayerRef.current);
        liveLayerRef.current = null;
      }
      setPoints([]);
      setLiveDistanceMeters(null);
      setIsFinished(false);
    };
  }, [enabled, map]);

  // Render confirmed points, polylines, and segment midpoint distance badges
  useEffect(() => {
    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }

    if (!enabled || points.length === 0) return;

    const group = L.layerGroup();

    // Draw main polyline connecting confirmed points
    if (points.length > 1) {
      L.polyline(points, {
        color: '#e9c947',
        weight: 3.5,
        dashArray: '6 5',
        opacity: 0.95,
      }).addTo(group);

      // Add automatic midpoint distance pills on each segment
      for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        const midLat = (p1.lat + p2.lat) / 2;
        const midLng = (p1.lng + p2.lng) / 2;
        const segDist = map.distance(p1, p2);

        const pillIcon = L.divIcon({
          className: 'geo-measure-midpoint-wrapper',
          html: `<div class="geo-measure-segment-pill">${formatMeasureDistance(segDist)}</div>`,
          iconSize: [64, 20],
          iconAnchor: [32, 10],
        });

        L.marker([midLat, midLng], {
          icon: pillIcon,
          interactive: false,
        }).addTo(group);
      }
    }

    // Draw vertex markers with cumulative distance tooltips
    let runningDist = 0;
    points.forEach((point, index) => {
      if (index > 0) {
        runningDist += map.distance(points[index - 1], point);
      }
      const label = index === 0 ? 'Start (0 m)' : `Pt ${index + 1}: ${formatMeasureDistance(runningDist)}`;

      L.circleMarker(point, {
        radius: 6,
        color: '#FFFFFF',
        fillColor: '#1E5A43',
        fillOpacity: 1,
        weight: 2,
      })
        .bindTooltip(label, {
          permanent: false,
          direction: 'top',
          className: 'geo-measure-vertex-tooltip',
        })
        .addTo(group);
    });

    group.addTo(map);
    layerRef.current = group;

    return () => {
      map.removeLayer(group);
      if (layerRef.current === group) layerRef.current = null;
    };
  }, [enabled, map, points]);

  // Bottom-right measurement control widget
  useEffect(() => {
    if (controlRef.current) {
      map.removeControl(controlRef.current);
      controlRef.current = null;
    }

    if (!enabled) return;

    const MeasureControl = L.Control.extend({
      options: { position: 'bottomright' as L.ControlPosition },
      onAdd() {
        const div = L.DomUtil.create('div', 'geo-measure-control');
        L.DomEvent.disableClickPropagation(div);

        const confirmedDistStr = points.length > 1
          ? formatMeasureDistance(accumulatedDistanceMeters)
          : null;

        const liveDelta = (liveDistanceMeters !== null && points.length > 0)
          ? Math.max(0, liveDistanceMeters - accumulatedDistanceMeters)
          : 0;

        let headlineValue = 'Click map to measure';
        if (points.length > 1) {
          // Primary headline always matches the confirmed line distance identically!
          headlineValue = confirmedDistStr || '0 m';
        } else if (points.length === 1 && liveDistanceMeters !== null) {
          headlineValue = formatMeasureDistance(liveDistanceMeters);
        }

        let subtextHtml = 'Click map point to begin';
        if (isFinished && points.length > 1) {
          subtextHtml = `<span style="color: #4C6B59; font-weight: 600;">Measurement finished (${points.length - 1} segment${points.length === 2 ? '' : 's'})</span>`;
        } else if (points.length > 1 && liveDistanceMeters !== null && !isFinished) {
          subtextHtml = `Line: <b>${confirmedDistStr}</b> &bull; +${formatMeasureDistance(liveDelta)} to cursor <span style="color:#1E5A43; font-weight: 600;">(${formatMeasureDistance(liveDistanceMeters)})</span>`;
        } else if (points.length > 1) {
          subtextHtml = `${points.length - 1} segment${points.length === 2 ? '' : 's'} connected`;
        } else if (points.length === 1) {
          subtextHtml = 'Move cursor and click to place point 2';
        }

        div.innerHTML = `
          <div class="geo-measure-header">
            <small>${isFinished ? 'Distance' : 'Measuring'}</small>
            <span class="geo-measure-badge">${points.length} pt${points.length === 1 ? '' : 's'}</span>
          </div>
          <strong class="geo-measure-value">${headlineValue}</strong>
          <div class="geo-measure-subtext">
            ${subtextHtml}
          </div>
          <div class="geo-measure-actions">
            ${points.length > 1 && !isFinished ? '<button type="button" class="btn-finish">Finish</button>' : ''}
            ${isFinished ? '<button type="button" class="btn-resume">Resume</button>' : ''}
            ${points.length > 1 && !isFinished ? '<button type="button" class="btn-undo">Undo</button>' : ''}
            ${points.length > 0 ? '<button type="button" class="btn-clear">Clear</button>' : ''}
          </div>
        `;

        div.querySelector('.btn-finish')?.addEventListener('click', () => {
          if (liveLayerRef.current) liveLayerRef.current.clearLayers();
          setLiveDistanceMeters(null);
          setIsFinished(true);
        });

        div.querySelector('.btn-resume')?.addEventListener('click', () => {
          setIsFinished(false);
        });

        div.querySelector('.btn-undo')?.addEventListener('click', () => {
          setPoints(prev => prev.slice(0, -1));
          if (liveLayerRef.current) liveLayerRef.current.clearLayers();
          setLiveDistanceMeters(null);
          setIsFinished(false);
        });

        div.querySelector('.btn-clear')?.addEventListener('click', () => {
          setPoints([]);
          if (liveLayerRef.current) liveLayerRef.current.clearLayers();
          setLiveDistanceMeters(null);
          setIsFinished(false);
        });

        return div;
      },
    });

    const control = new MeasureControl();
    control.addTo(map);
    controlRef.current = control;

    return () => {
      map.removeControl(control);
      if (controlRef.current === control) controlRef.current = null;
    };
  }, [accumulatedDistanceMeters, enabled, isFinished, liveDistanceMeters, map, points.length]);

  return null;
}

interface LocationDetails {
  shortLabel: string;
  fullLabel: string;
}

const geocodeCache = new Map<string, LocationDetails>();

async function reverseGeocodePoint(lat: number, lng: number): Promise<LocationDetails> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (geocodeCache.has(key)) {
    return geocodeCache.get(key)!;
  }

  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
      format: 'jsonv2',
      addressdetails: '1',
      zoom: '12',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const data = await res.json();
      if (data) {
        const addr = data.address || {};
        const place = addr.city || addr.town || addr.village || addr.municipality || addr.suburb || addr.hamlet || addr.county;
        const region = addr.state || addr.country;

        let shortLabel = '';
        if (place && region && place !== region) {
          shortLabel = `${place}, ${region}`;
        } else if (place) {
          shortLabel = place;
        } else if (region) {
          shortLabel = region;
        } else if (data.name) {
          shortLabel = data.name;
        } else if (data.display_name) {
          shortLabel = data.display_name.split(',')[0].trim();
        } else {
          shortLabel = `${lat.toFixed(3)}°, ${lng.toFixed(3)}°`;
        }

        const fullLabel = data.display_name || `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`;
        const result = { shortLabel, fullLabel };
        geocodeCache.set(key, result);
        return result;
      }
    }
  } catch (e) {
    // Graceful fallback on network timeout or failure
  }

  const fallback = {
    shortLabel: `${lat.toFixed(3)}°, ${lng.toFixed(3)}°`,
    fullLabel: `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`,
  };
  geocodeCache.set(key, fallback);
  return fallback;
}

function ElevationTransectTool({
  enabled,
  onTransectDrawn,
  hoverPoint,
}: {
  enabled: boolean;
  onTransectDrawn?: (coords: number[][], startLocation?: string, endLocation?: string) => void;
  hoverPoint?: { lat: number; lng: number } | null;
}) {
  const map = useMap();
  const [points, setPoints] = useState<L.LatLng[]>([]);
  const [pointLocations, setPointLocations] = useState<{ [index: number]: LocationDetails }>({});
  const layerRef = useRef<L.LayerGroup | null>(null);
  const hoverMarkerRef = useRef<L.Marker | null>(null);
  const controlRef = useRef<L.Control | null>(null);

  const distanceMeters = points.reduce((total, point, index) => {
    if (index === 0) return total;
    return total + map.distance(points[index - 1], point);
  }, 0);

  useEffect(() => {
    if (!enabled) return;

    const container = map.getContainer();
    container.classList.add('geo-transect-mode');
    const handleClick = (e: L.LeafletMouseEvent) => {
      setPoints(prev => {
        const next = [...prev, e.latlng];
        const pointIdx = next.length - 1;
        reverseGeocodePoint(e.latlng.lat, e.latlng.lng).then(loc => {
          setPointLocations(prevLocs => ({ ...prevLocs, [pointIdx]: loc }));
        });
        return next;
      });
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
      container.classList.remove('geo-transect-mode');
      setPoints([]);
      setPointLocations({});
    };
  }, [enabled, map]);

  // Update transect line and markers on map
  useEffect(() => {
    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }

    if (!enabled || points.length === 0) return;

    const group = L.layerGroup();
    if (points.length > 1) {
      // Glow underlay
      L.polyline(points, {
        color: '#06b6d4',
        weight: 6,
        opacity: 0.35,
      }).addTo(group);

      // Core transect polyline
      L.polyline(points, {
        color: '#22d3ee',
        weight: 3,
        dashArray: '5 4',
      }).addTo(group);
    }

    points.forEach((point, index) => {
      const isStart = index === 0;
      const isEnd = index === points.length - 1 && points.length > 1;
      const markerColor = isStart ? '#22c55e' : isEnd ? '#ef4444' : '#06b6d4';
      const loc = pointLocations[index];
      const locLabel = loc?.shortLabel;

      let tooltipHtml = `<div style="font-family:monospace;font-size:11px;padding:3px 6px;color:#EDE8DB;background:#1B1D19;border:1px solid #35372E;border-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,0.6);">`;
      if (isStart) {
        tooltipHtml += `<strong style="color:#22c55e;">Start (Point A)</strong>${locLabel ? `<br/><span style="color:#ffffff;">${locLabel}</span>` : '<br/><span style="color:#8B8C7F;">Resolving location...</span>'}`;
      } else if (isEnd) {
        tooltipHtml += `<strong style="color:#ef4444;">End (Point B)</strong>${locLabel ? `<br/><span style="color:#ffffff;">${locLabel}</span>` : '<br/><span style="color:#8B8C7F;">Resolving location...</span>'}`;
      } else {
        tooltipHtml += `<strong style="color:#22d3ee;">Vertex ${index + 1}</strong>${locLabel ? `<br/><span style="color:#ffffff;">${locLabel}</span>` : ''}`;
      }
      tooltipHtml += `</div>`;

      L.circleMarker(point, {
        radius: isStart || isEnd ? 7 : 5,
        color: '#1B1D19',
        fillColor: markerColor,
        fillOpacity: 1,
        weight: 2,
      })
        .bindTooltip(tooltipHtml, {
          permanent: isStart || isEnd,
          direction: 'top',
          opacity: 0.95,
          offset: [0, -8],
        })
        .addTo(group);
    });

    group.addTo(map);
    layerRef.current = group;

    return () => {
      map.removeLayer(group);
      if (layerRef.current === group) layerRef.current = null;
    };
  }, [enabled, map, points, pointLocations]);

  // Dynamic hover marker synced with chart cursor
  useEffect(() => {
    if (hoverMarkerRef.current) {
      map.removeLayer(hoverMarkerRef.current);
      hoverMarkerRef.current = null;
    }

    if (!hoverPoint) return;

    const icon = L.divIcon({
      className: 'geo-transect-hover-pin',
      html: `<div style="width:14px;height:14px;background:#f59e0b;border:2px solid #ffffff;border-radius:50%;box-shadow:0 0 10px rgba(245,158,11,0.9);"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7]
    });

    const marker = L.marker([hoverPoint.lat, hoverPoint.lng], { icon, zIndexOffset: 2000 }).addTo(map);
    hoverMarkerRef.current = marker;

    return () => {
      if (hoverMarkerRef.current) {
        map.removeLayer(hoverMarkerRef.current);
        hoverMarkerRef.current = null;
      }
    };
  }, [hoverPoint, map]);

  // Transect bottom tool control
  useEffect(() => {
    if (controlRef.current) {
      map.removeControl(controlRef.current);
      controlRef.current = null;
    }

    if (!enabled) return;

    const TransectControl = L.Control.extend({
      options: { position: 'bottomright' as L.ControlPosition },
      onAdd() {
        const div = L.DomUtil.create('div', 'geo-transect-control');
        L.DomEvent.disableClickPropagation(div);
        const distKm = (distanceMeters / 1000).toFixed(2);
        div.style.backgroundColor = 'rgba(250, 249, 245, 0.96)';
        div.style.border = '1px solid #D9DDD8';
        div.style.padding = '8px 12px';
        div.style.borderRadius = '4px';
        div.style.color = '#16201B';
        div.style.fontSize = '11px';
        div.style.fontFamily = 'monospace';
        div.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)';
        div.style.display = 'flex';
        div.style.flexDirection = 'column';
        div.style.gap = '6px';
        div.style.minWidth = '220px';

        const startLoc = pointLocations[0]?.shortLabel || (points[0] ? `${points[0].lat.toFixed(3)}°, ${points[0].lng.toFixed(3)}°` : null);
        const endLoc = (points.length > 1 && pointLocations[points.length - 1]?.shortLabel) || (points.length > 1 ? `${points[points.length - 1].lat.toFixed(3)}°, ${points[points.length - 1].lng.toFixed(3)}°` : null);

        let routeHtml = '';
        if (startLoc && endLoc) {
          routeHtml = `
            <div style="background:#F4F5F3;border:1px solid #D9DDD8;border-radius:4px;padding:4px 6px;margin-top:2px;">
              <div style="color:#5E6963;font-size:9.5px;text-transform:uppercase;">Elevation Transect Route</div>
              <div style="font-weight:600;display:flex;align-items:center;gap:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:1px;">
                <span style="color:#4C6B59;">${startLoc}</span>
                <span style="color:#5E6963;">→</span>
                <span style="color:#1E5A43;">${endLoc}</span>
              </div>
            </div>
          `;
        } else if (startLoc) {
          routeHtml = `
            <div style="background:#F4F5F3;border:1px solid #D9DDD8;border-radius:4px;padding:4px 6px;margin-top:2px;">
              <div style="color:#5E6963;font-size:9.5px;text-transform:uppercase;">Starting Point (A)</div>
              <div style="font-weight:600;color:#4C6B59;margin-top:1px;">${startLoc}</div>
            </div>
          `;
        }

        div.innerHTML = `
          <div style="font-weight: 700; color: #16201B; display: flex; align-items: center; gap: 6px;">
            <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#1E5A43;"></span>
            Elevation Transect Line
          </div>
          ${routeHtml}
          <div style="color: #5E6963;">
            ${points.length < 2 ? 'Click on map to place transect points (min 2 points)' : `${points.length} points &middot; <strong style="color:#16201B">${distKm} km</strong>`}
          </div>
          <div style="display: flex; gap: 6px; margin-top: 4px;">
            ${points.length >= 2 ? `<button id="btn-calc-profile" type="button" style="flex:1;background:#1E5A43;color:#ffffff;border:1px solid #174A37;padding:5px 8px;border-radius:4px;cursor:pointer;font-weight:600;font-size:10.5px;">Get Profile</button>` : ''}
            ${points.length > 0 ? `<button id="btn-undo-point" type="button" style="background:#F4F5F3;color:#16201B;border:1px solid #D9DDD8;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:10.5px;">Undo</button>` : ''}
            ${points.length > 0 ? `<button id="btn-clear-transect" type="button" style="background:#F4F5F3;color:#174A37;border:1px solid #D9DDD8;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:10.5px;">Clear</button>` : ''}
          </div>
        `;

        div.querySelector('#btn-calc-profile')?.addEventListener('click', () => {
          if (onTransectDrawn && points.length >= 2) {
            const startName = pointLocations[0]?.shortLabel || `${points[0].lat.toFixed(3)}°, ${points[0].lng.toFixed(3)}°`;
            const endName = pointLocations[points.length - 1]?.shortLabel || `${points[points.length - 1].lat.toFixed(3)}°, ${points[points.length - 1].lng.toFixed(3)}°`;
            onTransectDrawn(points.map(p => [p.lng, p.lat]), startName, endName);
          }
        });

        div.querySelector('#btn-undo-point')?.addEventListener('click', () => {
          setPoints(prev => {
            const next = prev.slice(0, -1);
            setPointLocations(prevLocs => {
              const updated = { ...prevLocs };
              delete updated[next.length];
              return updated;
            });
            return next;
          });
        });

        div.querySelector('#btn-clear-transect')?.addEventListener('click', () => {
          setPoints([]);
          setPointLocations({});
        });

        return div;
      },
    });

    const control = new TransectControl();
    control.addTo(map);
    controlRef.current = control;

    return () => {
      map.removeControl(control);
      if (controlRef.current === control) controlRef.current = null;
    };
  }, [distanceMeters, enabled, map, onTransectDrawn, points, pointLocations]);

  return null;
}

function ElevationProfilePanel({
  profileData,
  onClose,
  onHoverPoint,
}: {
  profileData: any;
  onClose: () => void;
  onHoverPoint: (pt: { lat: number; lng: number } | null) => void;
}) {
  const summary = profileData.summary;
  const points = profileData.points;
  const startLoc = summary.start_location;
  const endLoc = summary.end_location;
  const routeTitle = summary.route_title || (startLoc && endLoc ? `${startLoc} → ${endLoc}` : null);

  const handleExportCSV = () => {
    const rows = [
      ['distance_km', 'elevation_m', 'latitude', 'longitude'],
      ...points.map((p: any) => [p.distance_km, p.elevation_m, p.lat, p.lng])
    ];
    const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    const sanitizedTitle = (routeTitle || 'transect').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.setAttribute('download', `elevation_profile_${sanitizedTitle}_${summary.total_distance_km}km.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <DraggableContainer centerHorizontally defaultPosition={{ x: 0, y: 'var(--map-bottom)', bottom: true }} zIndex={1007}>
      <div className="w-[94vw] max-w-4xl bg-[#FFFFFF]/98 border border-[#D9DDD8] rounded shadow-lg p-4 text-[#16201B] space-y-3 cursor-grab active:cursor-grabbing">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D9DDD8] pb-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-[#16201B]">
              Elevation profile
            </span>
            {routeTitle ? (
              <span className="text-xs font-medium text-[#1E5A43] bg-[#1E5A43]/10 px-2 py-0.5 rounded border border-[#1E5A43]/30 font-mono">
                {routeTitle}
              </span>
            ) : null}
            <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#F4F5F3] text-[#3D4741] border border-[#D9DDD8] font-mono">
              Copernicus 30 m elevation
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="text-xs px-2.5 py-1 bg-[#F4F5F3] hover:bg-[#E9ECE8] border border-[#D9DDD8] rounded text-[#16201B] font-medium cursor-pointer flex items-center gap-1 transition"
              title="Download CSV of elevation profile"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-[#5E6963] hover:text-[#16201B] p-1 rounded transition cursor-pointer text-sm font-bold"
              title="Close profile"
            >
              ×
            </button>
          </div>
        </div>

        {/* Route Details Bar */}
        {(startLoc || endLoc || summary.start_point) && (
          <div className="bg-[#F4F5F3] border border-[#D9DDD8] rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-[#5E6963] text-xs font-medium">Point A (Start):</span>
              <span className="text-[#16201B] font-medium font-mono">
                {startLoc || (summary.start_point ? `${summary.start_point.lat.toFixed(4)}°, ${summary.start_point.lng.toFixed(4)}°` : 'Start')}
              </span>
            </div>

            <div className="text-[#5E6963] font-bold px-2 hidden sm:inline">→</div>

            <div className="flex items-center gap-2">
              <span className="text-[#5E6963] text-xs font-medium">Point B (End):</span>
              <span className="text-[#16201B] font-medium font-mono">
                {endLoc || (summary.end_point ? `${summary.end_point.lat.toFixed(4)}°, ${summary.end_point.lng.toFixed(4)}°` : 'End')}
              </span>
            </div>

            <div className="text-[#5E6963] text-xs ml-auto">
              Distance: <strong className="text-[#16201B] font-mono font-semibold">{summary.total_distance_km} km</strong>
            </div>
          </div>
        )}

        {/* Summary Badges Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-center text-xs">
          <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-1.5 rounded">
            <span className="text-[10.5px] text-[#5E6963] font-medium">Total Distance</span>
            <div className="font-semibold text-[#16201B] font-mono mt-0.5">{summary.total_distance_km} km</div>
          </div>
          <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-1.5 rounded">
            <span className="text-[10.5px] text-[#5E6963] font-medium">Min Elevation</span>
            <div className="font-semibold text-[#4C6B59] font-mono mt-0.5">{summary.min_elevation_m} m</div>
          </div>
          <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-1.5 rounded">
            <span className="text-[10.5px] text-[#5E6963] font-medium">Max Elevation</span>
            <div className="font-semibold text-[#1E5A43] font-mono mt-0.5">{summary.max_elevation_m} m</div>
          </div>
          <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-1.5 rounded">
            <span className="text-[10.5px] text-[#5E6963] font-medium">Relief (Δ)</span>
            <div className="font-semibold text-[#16201B] font-mono mt-0.5">{summary.elevation_relief_m} m</div>
          </div>
          <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-1.5 rounded">
            <span className="text-[10.5px] text-[#5E6963] font-medium">Gain / Loss</span>
            <div className="font-semibold text-[#16201B] font-mono mt-0.5">+{summary.elevation_gain_m}m / -{summary.elevation_loss_m}m</div>
          </div>
          <div className="bg-[#F4F5F3] border border-[#D9DDD8] p-1.5 rounded">
            <span className="text-[10.5px] text-[#5E6963] font-medium">Max Grade</span>
            <div className="font-semibold text-[#16201B] font-mono mt-0.5">{summary.max_grade_pct}%</div>
          </div>
        </div>

        {/* Profile AreaChart */}
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={points}
              margin={{ top: 10, right: 15, left: -10, bottom: 0 }}
              onMouseMove={(e: any) => {
                if (e && e.activePayload && e.activePayload.length) {
                  const pt = e.activePayload[0].payload;
                  onHoverPoint({ lat: pt.lat, lng: pt.lng });
                }
              }}
              onMouseLeave={() => onHoverPoint(null)}
            >
              <defs>
                <linearGradient id="elevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#33606E" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#33606E" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" vertical={false} />
              <XAxis
                dataKey="distance_km"
                unit=" km"
                tick={{ fill: '#5E6963', fontSize: 10, fontFamily: 'monospace' }}
              />
              <YAxis
                unit=" m"
                domain={['dataMin - 10', 'dataMax + 10']}
                tick={{ fill: '#5E6963', fontSize: 10, fontFamily: 'monospace' }}
              />
              <RechartsTooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #D9DDD8',
                  borderRadius: 4,
                  color: '#16201B',
                  fontSize: 11,
                  fontFamily: 'monospace',
                  boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)',
                }}
                formatter={(val: any) => [`${val} m`, 'Elevation']}
                labelFormatter={(label: any) => `Distance: ${label} km`}
              />
              <Area
                type="monotone"
                dataKey="elevation_m"
                stroke="#33606E"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#elevGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </DraggableContainer>
  );
}

function SearchLocationMarker({
  location,
  aoiCoords,
  onSetAOI,
}: {
  location?: SearchLocation | null;
  aoiCoords: number[][];
  onSetAOI?: (lat: number, lng: number) => void;
}) {
  const map = useMap();
  const markerRef = useRef<L.Marker | null>(null);
  const aoiRef = useRef(aoiCoords);

  useEffect(() => {
    aoiRef.current = aoiCoords;
  }, [aoiCoords]);

  useEffect(() => {
    if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }

    if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lng)) return;

    // Reopening an analysis restores its place too. The area is already drawn there, so
    // don't zoom past it or offer to create another one on top.
    const area = aoiRef.current;
    if (area.length > 2 && L.latLngBounds(area.map(([lng, lat]) => L.latLng(lat, lng))).contains([location.lat, location.lng])) return;

    // Smoothly fly to target location with close zoom (15) so user is immediately at the exact place
    const targetZoom = Math.max(map.getZoom(), 15);
    map.flyTo([location.lat, location.lng], targetZoom, {
      duration: 1.5,
      easeLinearity: 0.25,
    });

    const shortTitle = location.shortLabel || 'Target Point';

    // Custom pointing arrow pin with ground beacon & title badge
    const icon = L.divIcon({
      className: 'geo-search-pin-wrapper',
      html: `
        <div class="geo-search-pin-container">
          <div class="geo-search-target-ring"></div>
          <div class="geo-search-target-dot"></div>
          <div class="geo-search-pin-body">
            <div class="geo-search-pin-badge">${shortTitle}</div>
            <div class="geo-search-pin-icon-wrap">
              <svg viewBox="0 0 32 42" width="32" height="42" fill="none">
                <path d="M16 41 C16 41 2 24.5 2 15 C2 7.268 8.268 1 16 1 C23.732 1 30 7.268 30 15 C30 24.5 16 41 16 41 Z" fill="#1E5A43" stroke="#FFFFFF" stroke-width="2" />
                <circle cx="16" cy="15" r="7.5" fill="#FFFFFF"/>
                <circle cx="16" cy="15" r="4" fill="#174A37"/>
              </svg>
            </div>
          </div>
        </div>
      `,
      iconSize: [140, 64],
      iconAnchor: [70, 64],
      popupAnchor: [0, -64],
    });

    const popupNode = document.createElement('div');
    popupNode.className = 'p-3 space-y-2 text-[#16201B]';
    popupNode.innerHTML = `
      <div style="display: flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 700; color: #1E5A43; text-transform: uppercase; letter-spacing: 0.05em;">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>
        <span>Location Target</span>
      </div>
      <div>
        <div style="font-weight: 600; font-size: 12px; color: #16201B; line-height: 1.2;">${location.shortLabel || 'Selected Point'}</div>
        <div style="font-size: 10px; color: #5E6963; margin-top: 2px; max-height: 36px; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;">${location.label}</div>
      </div>
      <div style="font-family: 'IBM Plex Mono', monospace; font-size: 10px; background: #F4F5F3; padding: 4px 8px; border-radius: 4px; border: 1px solid #D9DDD8; color: #16201B;">
        ${location.lat.toFixed(5)}°, ${location.lng.toFixed(5)}°
      </div>
      ${onSetAOI ? `
        <button id="geo-btn-create-aoi-popup" style="width: 100%; margin-top: 6px; padding: 6px 10px; background: #1E5A43; color: #FFFFFF; font-size: 11px; font-weight: 600; border-radius: 4px; border: 1px solid #174A37; display: flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer; transition: background 150ms;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/><path d="M3 9h18"/><path d="M3 15h18"/></svg>
          <span>Use a 5 km box here</span>
        </button>
      ` : ''}
    `;

    if (onSetAOI) {
      const aoiBtn = popupNode.querySelector('#geo-btn-create-aoi-popup');
      if (aoiBtn) {
        aoiBtn.addEventListener('click', () => {
          markerRef.current?.closePopup();
          onSetAOI(location.lat, location.lng);
        });
      }
    }

    const marker = L.marker([location.lat, location.lng], { 
      icon, 
      keyboard: false,
      zIndexOffset: 1000 
    })
      .bindPopup(popupNode, {
        className: 'geo-custom-popup',
        maxWidth: 260,
        autoPanPaddingTopLeft: L.point(16, 116),
        autoPanPaddingBottomRight: L.point(16, 40),
      })
      .addTo(map);

    const openTimer = setTimeout(() => {
      marker.openPopup();
    }, 500);

    markerRef.current = marker;
    return () => {
      clearTimeout(openTimer);
      map.removeLayer(marker);
      if (markerRef.current === marker) markerRef.current = null;
    };
  }, [location, map, onSetAOI]);

  return null;
}

// ────────────────────── Spectral Inspector Interactive Handler ──────────────────────
function SpectralInspectorHandler({
  enabled,
  onInspectClick,
  inspectedPoint,
}: {
  enabled?: boolean;
  onInspectClick?: (lat: number, lng: number) => void;
  inspectedPoint?: { lat: number; lng: number } | null;
}) {
  const map = useMap();
  const markerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    if (!map || !enabled || !onInspectClick) return;

    const container = map.getContainer();
    const prevCursor = container.style.cursor;
    container.style.cursor = 'crosshair';

    const onClick = (e: L.LeafletMouseEvent) => {
      onInspectClick(e.latlng.lat, e.latlng.lng);
    };

    map.on('click', onClick);

    return () => {
      container.style.cursor = prevCursor;
      map.off('click', onClick);
    };
  }, [map, enabled, onInspectClick]);

  // Marker for current inspected point
  useEffect(() => {
    if (!map) return;

    if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }

    if (inspectedPoint) {
      const marker = L.circleMarker([inspectedPoint.lat, inspectedPoint.lng], {
        radius: 8,
        color: '#F8FAFC',
        fillColor: '#06B6D4',
        fillOpacity: 0.9,
        weight: 2.5,
      }).addTo(map);

      marker.bindTooltip(
        `<div style="font-family:monospace;font-size:11px;padding:2px;"><b>Inspected Pixel</b><br/>${inspectedPoint.lat.toFixed(5)}°, ${inspectedPoint.lng.toFixed(5)}°</div>`,
        { permanent: false, direction: 'top', opacity: 0.95 }
      );

      markerRef.current = marker;
    }

    return () => {
      if (markerRef.current && map) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
    };
  }, [map, inspectedPoint]);

  return null;
}

// ────────────────────── Pixel Timeline (Historical Disturbance) Interactive Handler ──────────────────────
function PixelTimelineHandler({
  enabled,
  onInspectClick,
  inspectedPoint,
}: {
  enabled?: boolean;
  onInspectClick?: (lat: number, lng: number) => void;
  inspectedPoint?: { lat: number; lng: number } | null;
}) {
  const map = useMap();
  const markerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    if (!map || !enabled || !onInspectClick) return;

    const container = map.getContainer();
    const prevCursor = container.style.cursor;
    container.style.cursor = 'crosshair';

    const onClick = (e: L.LeafletMouseEvent) => {
      onInspectClick(e.latlng.lat, e.latlng.lng);
    };

    map.on('click', onClick);

    return () => {
      container.style.cursor = prevCursor;
      map.off('click', onClick);
    };
  }, [map, enabled, onInspectClick]);

  // Marker for current inspected point
  useEffect(() => {
    if (!map) return;

    if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }

    if (inspectedPoint) {
      const marker = L.circleMarker([inspectedPoint.lat, inspectedPoint.lng], {
        radius: 8,
        color: '#EDE8DB',
        fillColor: '#3498db',
        fillOpacity: 0.9,
        weight: 2.5,
      }).addTo(map);

      marker.bindTooltip(
        `<div style="font-family:monospace;font-size:11px;padding:2px;"><b>5-Year Timeline Target</b><br/>${inspectedPoint.lat.toFixed(5)}°, ${inspectedPoint.lng.toFixed(5)}°</div>`,
        { permanent: false, direction: 'top', opacity: 0.95 }
      );

      markerRef.current = marker;
    }

    return () => {
      if (markerRef.current && map) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
    };
  }, [map, inspectedPoint]);

  return null;
}

// ────────────────────── Building Footprints Vector Layer ──────────────────────
function BuildingFootprintsLayer({
  geojsonData,
  visible,
}: {
  geojsonData?: any;
  visible?: boolean;
}) {
  const map = useMap();
  const layerRef = useRef<L.GeoJSON | null>(null);

  useEffect(() => {
    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }

    if (!visible || !geojsonData || !geojsonData.features || geojsonData.features.length === 0) {
      return;
    }

    try {
      layerRef.current = L.geoJSON(geojsonData, {
        style: {
          color: '#8F6A1C',
          weight: 1.8,
          fillColor: '#8F6A1C',
          fillOpacity: 0.35,
          dashArray: '3 2',
        },
        onEachFeature: (feature, layer) => {
          const props = feature.properties || {};
          const popupContent = `
            <div style="font-family: 'IBM Plex Sans', sans-serif; font-size: 12px; color: #EDE8DB; background: #1B1D19; padding: 6px 10px; border-radius: 4px; border: 1px solid #35372E;">
              <div style="font-weight: 600; color: #8F6A1C; margin-bottom: 2px;">Building #${props.id || 1}</div>
              <div>Area: <b>${props.area_m2 || 0} m²</b></div>
              <div>Perimeter: <b>${props.perimeter_m || 0} m</b></div>
              <div>Compactness: <b>${props.compactness || 0}</b></div>
              <div>Est. Height: <b>${props.height_est_m || 3.2} m</b></div>
            </div>
          `;
          layer.bindPopup(popupContent);
          layer.bindTooltip(`Bldg #${props.id}: ${props.area_m2} m²`, {
            sticky: true,
            direction: 'top',
            className: 'geo-note-tooltip',
          });
        },
        pane: 'overlayPane',
      }).addTo(map);
    } catch (e) {
      console.error("Error rendering building footprints layer:", e);
    }

    return () => {
      if (layerRef.current) {
        map.removeLayer(layerRef.current);
        layerRef.current = null;
      }
    };
  }, [map, geojsonData, visible]);

  return null;
}

export default function MapComponent({
  onAOIDrawn,
  aoiCoords: externalAoiCoords = [],
  trueColorUrl,
  falseColorUrl,
  ndviUrl,
  classifiedUrl,
  slopeUrl,
  elevationUrl,
  hillshadeUrl,
  ndbiUrl,
  mndwiUrl,
  nbrUrl,
  sarUrl,
  climateTempUrl,
  climatePrecipUrl,
  climateSoilUrl,
  landsatTrueColorUrl,
  landsatFalseColorUrl,
  landsatNdviUrl,
  changeYearUrl,
  changeMagnitudeUrl,
  opacity,
  activeLayer,
  mapCenter,
  mapZoom,
  searchLocation,
  onSetAOIAtPoint,
  confidenceVisible = false,
  confidenceUrl,
  measurementMode = false,
  noteMode = false,
  notes = [],
  onNoteAdd,
  swipeActive: externalSwipeActive,
  onSwipeActiveChange,
  correctMode = false,
  corrections = [],
  onCorrectionAdd = () => {},
  spectralInspectorMode = false,
  onSpectralInspectorClick,
  inspectedSpectralCoord,
  timelineMode = false,
  onTimelineClick,
  inspectedTimelineCoord,
  buildingFootprintsGeoJSON,
  showBuildings = true,
  transectMode = false,
  onTransectDrawn,
  elevationProfileData,
  onClearElevationProfile,
  onCursorMove,
}: MapComponentProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [swipeActive, setSwipeActive] = useState(externalSwipeActive ?? false);
  const [swipeLeft, setSwipeLeft] = useState<string>('true_color');
  const [swipeRight, setSwipeRight] = useState<string>('classified');
  const [aoiCoords, setAoiCoords] = useState<number[][]>(externalAoiCoords);
  const [hoverTransectPoint, setHoverTransectPoint] = useState<{ lat: number; lng: number } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAoiCoords(externalAoiCoords);
  }, [externalAoiCoords]);

  // Sync external swipeActive prop changes
  useEffect(() => {
    if (externalSwipeActive !== undefined) {
      setSwipeActive(externalSwipeActive);
    }
  }, [externalSwipeActive]);

  // Wrap onAOIDrawn to also track coords locally for the AOI boundary
  const handleAOIDrawn = useCallback((coords: number[][]) => {
    setAoiCoords(coords);
    onAOIDrawn(coords);
  }, [onAOIDrawn]);

  // Handle toggle of swipe comparing
  const handleToggleSwipe = () => {
    const nextVal = !swipeActive;
    setSwipeActive(nextVal);
    if (onSwipeActiveChange) {
      onSwipeActiveChange(nextVal);
    }
  };

  // Determine if there are active overlays
  const hasOverlays = !!(
    trueColorUrl ||
    falseColorUrl ||
    ndviUrl ||
    classifiedUrl ||
    slopeUrl ||
    elevationUrl ||
    hillshadeUrl ||
    ndbiUrl ||
    mndwiUrl ||
    nbrUrl ||
    sarUrl ||
    climateTempUrl ||
    climatePrecipUrl ||
    climateSoilUrl ||
    landsatTrueColorUrl ||
    landsatFalseColorUrl ||
    landsatNdviUrl ||
    changeYearUrl ||
    changeMagnitudeUrl
  );

  // Layers that can be swiped
  const layerUrls: Record<string, string | undefined> = {
    true_color: trueColorUrl,
    false_color: falseColorUrl,
    ndvi: ndviUrl,
    sar: sarUrl,
    landsat_true_color: landsatTrueColorUrl,
    landsat_false_color: landsatFalseColorUrl,
    landsat_ndvi: landsatNdviUrl,
    change_year: changeYearUrl,
    change_magnitude: changeMagnitudeUrl,
    classified: classifiedUrl,
    climate_temp: climateTempUrl,
    climate_precip: climatePrecipUrl,
    climate_soil: climateSoilUrl,
    slope: slopeUrl,
    elevation: elevationUrl,
    hillshade: hillshadeUrl,
    ndbi: ndbiUrl,
    mndwi: mndwiUrl,
    nbr: nbrUrl,
  };

  // Available layers for swipe dropdowns
  const availableLayers = Object.entries(layerUrls).filter(([, url]) => !!url);

  // Fullscreen toggle using the native Fullscreen API
  const toggleFullscreen = useCallback(() => {
    const target = (containerRef.current?.closest('.map-canvas') || containerRef.current) as HTMLElement;
    if (!target) return;

    if (!document.fullscreenElement) {
      target.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  // Listen for fullscreen toggle and fullscreen changes (e.g., user pressing Escape)
  useEffect(() => {
    const handleToggle = () => toggleFullscreen();
    const handleChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    window.addEventListener('map-toggle-fullscreen', handleToggle);
    document.addEventListener('fullscreenchange', handleChange);
    return () => {
      window.removeEventListener('map-toggle-fullscreen', handleToggle);
      document.removeEventListener('fullscreenchange', handleChange);
    };
  }, [toggleFullscreen]);

  // Label helpers for swipe
  const layerLabel = (key: string) => {
    const labels: Record<string, string> = {
      true_color: 'True color',
      false_color: 'False color',
      ndvi: 'NDVI, vegetation',
      sar: 'Radar',
      change_year: 'Year of vegetation loss',
      change_magnitude: 'Severity of loss',
      classified: 'Land cover',
      slope: 'Slope',
      elevation: 'Elevation',
      hillshade: 'Hillshade',
      ndbi: 'Built-up (NDBI)',
      mndwi: 'Water (MNDWI)',
      nbr: 'Burn (NBR)',
      landsat_true_color: 'Landsat true color',
      landsat_false_color: 'Landsat false color',
      landsat_ndvi: 'Landsat NDVI',
    };
    return labels[key] || key;
  };

  // Determine if swipe mode can be activated (need at least 2 layers)
  const canSwipe = availableLayers.length >= 2;
  const swipeLeftUrl = layerUrls[swipeLeft];
  const swipeRightUrl = layerUrls[swipeRight];

  return (
    <div
      ref={containerRef}
      className={`geo-map-shell relative w-full h-full overflow-hidden ${isFullscreen ? 'bg-[#F4F5F3]' : ''}`}
    >
      <MapContainer
        center={mapCenter}
        zoom={mapZoom}
        zoomControl={false}
        zoomSnap={0.5}
        // With tile fading on, Leaflet can leave tiles of an earlier zoom stuck behind see-through label layers
        fadeAnimation={false}
        className="w-full h-full"
      >
        <MapController center={mapCenter} zoom={mapZoom} coords={externalAoiCoords} />

        {/* Base Layers */}
        <LayersControl position="bottomleft">
          <LayersControl.BaseLayer checked name="Satellite">
            <LayerGroup>
              <TileLayer
                attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                maxZoom={19}
              />
              <TileLayer
                attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
                maxZoom={19}
              />
              <TileLayer
                attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"
                maxZoom={19}
              />
            </LayerGroup>
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name="Streets">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              maxZoom={19}
            />
          </LayersControl.BaseLayer>
        </LayersControl>

        {/* Dynamic GEE Imagery Overlays: only shown when swipe is NOT active */}
        {!swipeActive && activeLayer === 'true_color' && trueColorUrl && (
          <TileLayer key={trueColorUrl} url={trueColorUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Sentinel-2" />
        )}
        {!swipeActive && activeLayer === 'false_color' && falseColorUrl && (
          <TileLayer key={falseColorUrl} url={falseColorUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Sentinel-2 False Color" />
        )}
        {!swipeActive && activeLayer === 'ndvi' && ndviUrl && (
          <TileLayer key={ndviUrl} url={ndviUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Sentinel-2 NDVI" />
        )}
        {!swipeActive && activeLayer === 'classified' && classifiedUrl && (
          <TileLayer key={classifiedUrl} url={classifiedUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Classifier" />
        )}
        {!swipeActive && activeLayer === 'slope' && slopeUrl && (
          <TileLayer key={slopeUrl} url={slopeUrl} opacity={opacity} zIndex={400} attribution="Copernicus DEM Slope" />
        )}
        {!swipeActive && activeLayer === 'elevation' && elevationUrl && (
          <TileLayer key={elevationUrl} url={elevationUrl} opacity={opacity} zIndex={400} attribution="Copernicus DEM Elevation" />
        )}
        {!swipeActive && activeLayer === 'hillshade' && hillshadeUrl && (
          <TileLayer key={hillshadeUrl} url={hillshadeUrl} opacity={opacity} zIndex={400} attribution="Copernicus DEM Hillshade" />
        )}
        {!swipeActive && activeLayer === 'ndbi' && ndbiUrl && (
          <TileLayer key={ndbiUrl} url={ndbiUrl} opacity={opacity} zIndex={400} attribution="Sentinel-2 NDBI Built-Up" />
        )}
        {!swipeActive && activeLayer === 'mndwi' && mndwiUrl && (
          <TileLayer key={mndwiUrl} url={mndwiUrl} opacity={opacity} zIndex={400} attribution="Sentinel-2 MNDWI Water" />
        )}
        {!swipeActive && activeLayer === 'nbr' && nbrUrl && (
          <TileLayer key={nbrUrl} url={nbrUrl} opacity={opacity} zIndex={400} attribution="Sentinel-2 NBR Burn Ratio" />
        )}
        {!swipeActive && activeLayer === 'sar' && sarUrl && (
          <TileLayer key={sarUrl} url={sarUrl} opacity={opacity} zIndex={400} attribution="Copernicus Sentinel-1 C-Band SAR" />
        )}
        {!swipeActive && activeLayer === 'landsat_true_color' && landsatTrueColorUrl && (
          <TileLayer key={landsatTrueColorUrl} url={landsatTrueColorUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Landsat 8/9" />
        )}
        {!swipeActive && activeLayer === 'landsat_false_color' && landsatFalseColorUrl && (
          <TileLayer key={landsatFalseColorUrl} url={landsatFalseColorUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Landsat 8/9 False Color" />
        )}
        {!swipeActive && activeLayer === 'landsat_ndvi' && landsatNdviUrl && (
          <TileLayer key={landsatNdviUrl} url={landsatNdviUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Landsat 8/9 NDVI" />
        )}
        {!swipeActive && activeLayer === 'change_year' && changeYearUrl && (
          <TileLayer key={changeYearUrl} url={changeYearUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine LandTrendr" />
        )}
        {!swipeActive && activeLayer === 'change_magnitude' && changeMagnitudeUrl && (
          <TileLayer key={changeMagnitudeUrl} url={changeMagnitudeUrl} opacity={opacity} zIndex={400} attribution="Google Earth Engine Disturbance Magnitude" />
        )}

        {/* Building Footprints Vector Layer */}
        <BuildingFootprintsLayer geojsonData={buildingFootprintsGeoJSON} visible={showBuildings} />

        <CorrectionTool enabled={correctMode} corrections={corrections} area={externalAoiCoords} classifiedUrl={classifiedUrl} onAdd={onCorrectionAdd} />

        {/* Spectral Inspector interactive click handler & marker */}
        <SpectralInspectorHandler
          enabled={spectralInspectorMode}
          onInspectClick={onSpectralInspectorClick}
          inspectedPoint={inspectedSpectralCoord}
        />

        {/* Pixel Timeline (Historical Disturbance Tracker) interactive click handler & marker */}
        <PixelTimelineHandler
          enabled={timelineMode}
          onInspectClick={onTimelineClick}
          inspectedPoint={inspectedTimelineCoord}
        />

        <SearchLocationMarker location={searchLocation} aoiCoords={aoiCoords} onSetAOI={onSetAOIAtPoint} />

        {confidenceVisible && confidenceUrl && (
          <TileLayer key={confidenceUrl} url={confidenceUrl} opacity={opacity} zIndex={450} attribution="Classifier confidence" />
        )}

        <NotesLayer
          notes={notes}
          noteMode={noteMode}
          onNoteAdd={onNoteAdd}
        />

        <MeasurementTool enabled={measurementMode} />

        <ElevationTransectTool
          enabled={transectMode}
          onTransectDrawn={onTransectDrawn}
          hoverPoint={hoverTransectPoint}
        />

        {/* Unified AOI Drawing & Boundary Controls */}
        <DrawControl coords={aoiCoords} onAOIDrawn={handleAOIDrawn} />

        {/* Coordinate Readout Tracker */}
        <CoordinateTracker onCursorMove={onCursorMove} />

        {/* Scale Bar */}
        <ScaleBar />

        {/* Minimap Overview */}

        {/* Swipe comparison: managed inside the map context */}
        {swipeActive && swipeLeftUrl && swipeRightUrl && (
          <SwipeControl
            leftUrl={swipeLeftUrl}
            rightUrl={swipeRightUrl}
            leftLabel={layerLabel(swipeLeft)}
            rightLabel={layerLabel(swipeRight)}
            opacity={opacity}
          />
        )}
      </MapContainer>

      {swipeActive && canSwipe && (
        <div className="swipe-bar">
          <select className="gc-field" value={swipeLeft} onChange={(e) => setSwipeLeft(e.target.value)} aria-label="Left layer">
            {availableLayers.map(([key]) => <option key={key} value={key}>{layerLabel(key)}</option>)}
          </select>
          <select className="gc-field" value={swipeRight} onChange={(e) => setSwipeRight(e.target.value)} aria-label="Right layer">
            {availableLayers.map(([key]) => <option key={key} value={key}>{layerLabel(key)}</option>)}
          </select>
          <button type="button" className="gc-btn gc-btn-sm" onClick={handleToggleSwipe}>Done</button>
        </div>
      )}

      {/* Legend */}
      {(confidenceVisible || (hasOverlays && activeLayer !== 'none')) && !swipeActive && (
        <div className="map-legend">
          {confidenceVisible ? (
            <div className="legend-ramp">
              <b>Classifier confidence</b>
              <div>{CONFIDENCE_RAMP.map((c) => <i key={c} style={{ background: c }} />)}</div>
              <p><span>30% or less</span><span>100%</span></p>
            </div>
          ) : (
            <details>
              <summary>{LAYER_INFO[activeLayer]?.title ?? layerLabel(activeLayer)}</summary>
              {activeLayer === 'classified' ? (
                <ul>{LULC_CLASSES.map((c) => <li key={c.name}><i style={{ background: c.color }} />{c.name}</li>)}</ul>
              ) : (
                <>
                  {LAYER_INFO[activeLayer] && <p>{LAYER_INFO[activeLayer].description}</p>}
                  <ul>{LAYER_INFO[activeLayer]?.bands?.map((b) => <li key={b.label}><i style={{ background: b.color }} />{b.label}</li>)}</ul>
                </>
              )}
            </details>
          )}
        </div>
      )}

      {/* ── Elevation Profile Transect Drawer / Panel ── */}
      {elevationProfileData && (
        <ElevationProfilePanel
          profileData={elevationProfileData}
          onClose={() => {
            if (onClearElevationProfile) onClearElevationProfile();
          }}
          onHoverPoint={setHoverTransectPoint}
        />
      )}
    </div>
  );
}
