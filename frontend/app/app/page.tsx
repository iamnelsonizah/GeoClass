'use client';

import { useRouter } from 'next/navigation';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/AuthContext';
import { ChevronDown, Loader2, PanelLeftClose, PanelRightClose, Trash2, X } from 'lucide-react';
import { SpectralData } from '@/components/DashboardCharts';
import { SpectralInspectorPanel, SpectralPixelData } from '@/components/SpectralInspectorPanel';
import { PixelTimelinePanel, PixelTimelineData } from '@/components/PixelTimelinePanel';
import { ChangeDetectionPanel, ChangeDetectionData } from '@/components/ChangeDetectionPanel';
import { STACBrowserModal } from '@/components/STACBrowserModal';
import { StudyAreaMapModal } from '@/components/StudyAreaMapModal';
import { generateJupyterNotebook } from '@/lib/notebookGenerator';
import { parseVectorFile } from '@/lib/vectorParsers';
import { API_BASE } from '@/lib/apiBase';
import { api } from '@/lib/api';
import { coordinateSuggestion, searchPlaces } from '@/lib/places';
import { formatLatLng, EXAMPLE_AREA, humanizeError } from '@/lib/geo';
import { WorkstationHeader } from '@/components/workstation/WorkstationHeader';
import { MAP_TOOLS, MapViewControls, WorkstationToolstrip, type MapTool } from '@/components/workstation/WorkstationToolstrip';
import {
  ClassData, Confidence, Correction, LocationSuggestion, MapNote, ResultMeta, SavedArea, LULC_CLASS_NAMES, LULC_COLORS, SAVED_AREAS,
} from '@/components/workstation/types';
import CustomTrainingModal from '@/components/workstation/CustomTrainingModal';
import { ClimateContextData } from '@/components/workstation/ClimateContextCard';
import ProjectShareModal from '@/components/workstation/ProjectShareModal';
import Notification from '@/components/workstation/Notification';
import MobileBottomNav, { type MobilePanel } from '@/components/workstation/MobileBottomNav';
import Dialog from '@/components/workstation/Dialog';
import ResultsPanel, { DOWNLOAD_FORMATS, type DownloadFormat, type ExtraAnalysis } from '@/components/workstation/ResultsPanel';
import LayersPanel from '@/components/workstation/LayersPanel';
import ReportView from '@/components/workstation/ReportView';
import CompareView from '@/components/workstation/CompareView';
import MonitorPanel from '@/components/workstation/MonitorPanel';
import CommandPalette, { type Command } from '@/components/workstation/CommandPalette';
import Tour, { type TourPanel } from '@/components/workstation/Tour';
import type { AnalysisStages } from '@/components/workstation/AnalysisProgress';
import { hasUnseenAlert, useMonitors } from '@/components/workstation/useMonitors';
import { useSavedWorkspaces } from '@/components/workstation/useSavedWorkspaces';
import { MAX_AOI_HA, calculateAOIArea, createBoundingBoxAOI, getLocationZoom } from '@/components/workstation/utils';

const SESSION_KEY = 'geoclass_active_session_state';
const TOUR_KEY = 'geoclass_tour_done';
const SENSOR_LABELS = { sentinel_2: 'Sentinel-2', landsat: 'Landsat 8/9' };

const MODEL_LABELS = {
  deep_learning: 'Random forest with texture',
  random_forest: 'Random forest',
  dynamic_world: 'Dynamic World, ready-made map',
} as const;

// Dynamically import the map component to avoid SSR errors with Leaflet
const MapComponent = dynamic(() => import('@/components/MapComponent'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full grid place-items-center text-[13px] text-[#5E6963]">Loading map…</div>
  )
});

export default function Home() {
  const router = useRouter();
  const { user, isAuthenticated, logout } = useAuth();
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);

  // Map State
  const [coords, setCoords] = useState<number[][]>([]);
  const [aoiAreaHa, setAoiAreaHa] = useState<number | null>(null);
  const [mapCenter, setMapCenter] = useState<[number, number]>([EXAMPLE_AREA.lat, EXAMPLE_AREA.lng]);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(11);
  const [locationQuery, setLocationQuery] = useState('');
  const [locationSuggestions, setLocationSuggestions] = useState<LocationSuggestion[]>([]);
  const [locationLoading, setLocationLoading] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<LocationSuggestion | null>(null);
  const [dismissedInvite, setDismissedInvite] = useState(false);
  // A run asked for before its area and dates have reached state (the example does this)
  const [analysisQueued, setAnalysisQueued] = useState(false);
  
  // Standard Configuration State
  const [startDate, setStartDate] = useState('2024-01-01');
  const [endDate, setEndDate] = useState('2024-12-31');
  const [cloudCover, setCloudCover] = useState(20);
  const [modelType, setModelType] = useState<'random_forest' | 'dynamic_world' | 'deep_learning'>('deep_learning');
  const [numTrees, setNumTrees] = useState(100);
  const [samplePoints, setSamplePoints] = useState(150);

  // Overlay Layer States
  const [activeLayer, setActiveLayer] = useState<'none' | 'true_color' | 'false_color' | 'ndvi' | 'classified' | 'slope' | 'elevation' | 'hillshade' | 'ndbi' | 'mndwi' | 'nbr' | 'sar' | 'change_year' | 'change_magnitude' | 'landsat_true_color' | 'landsat_false_color' | 'landsat_ndvi' | 'climate_temp' | 'climate_precip' | 'climate_soil'>('none');
  const [selectedSensor, setSelectedSensor] = useState<'sentinel_2' | 'landsat'>('sentinel_2');
  const [isSTACModalOpen, setIsSTACModalOpen] = useState(false);
  const [useSarFusion, setUseSarFusion] = useState(false);
  const [opacity, setOpacity] = useState(0.82);
  const [confidenceVisible, setConfidenceVisible] = useState(false);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [resultMeta, setResultMeta] = useState<ResultMeta | null>(null);
  // Fingerprint of the settings behind the result on screen, to tell when it is out of date
  const [resultSettings, setResultSettings] = useState<string | null>(null);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [noteDraft, setNoteDraft] = useState('Field observation');
  const [mapNotes, setMapNotes] = useState<MapNote[]>([]);
  
  const [activeTool, setActiveTool] = useState<MapTool>('pan');

  const [buildingFootprints, setBuildingFootprints] = useState<any>(null);
  const [buildingStats, setBuildingStats] = useState<{
    building_count: number;
    total_footprint_ha: number;
    total_footprint_m2: number;
    mean_building_area_m2: number;
    coverage_percentage: number;
    regularization_applied: boolean;
  } | null>(null);
  const [extractingBuildings, setExtractingBuildings] = useState(false);
  const [showBuildingLayer, setShowBuildingLayer] = useState(true);
  const [imageQuality, setImageQuality] = useState<{ usable_pixels_percentage: number; rating: string } | null>(null);
  const [waterDynamicsData, setWaterDynamicsData] = useState<any>(null);
  const [loadingWaterDynamics, setLoadingWaterDynamics] = useState(false);
  // Feature 1: Topographic & Terrain Slope Engine States
  const [terrainData, setTerrainData] = useState<any>(null);
  const [loadingTerrain, setLoadingTerrain] = useState(false);
  const [elevationProfileData, setElevationProfileData] = useState<any>(null);
  const [, setLoadingElevationProfile] = useState(false);

  // Feature 2: Spectral Indices Explorer & Band Math Inspector States
  const [spectralData, setSpectralData] = useState<SpectralData | null>(null);
  const [loadingSpectral, setLoadingSpectral] = useState(false);
  const [spectralPixelData, setSpectralPixelData] = useState<SpectralPixelData | null>(null);
  const [loadingPixelInspect, setLoadingPixelInspect] = useState(false);

  // Feature 3: Historical Time-Series & Disturbance Tracker States
  const [timelineData, setTimelineData] = useState<PixelTimelineData | null>(null);
  const [loadingTimeline, setLoadingTimeline] = useState(false);

  // Feature 4: Multi-Temporal Disturbance & Trend Break Engine (LandTrendr)
  const [changeDetectionData, setChangeDetectionData] = useState<ChangeDetectionData | null>(null);
  const [loadingChangeDetection, setLoadingChangeDetection] = useState(false);
  const [showChangePanel, setShowChangePanel] = useState(false);

  // Feature 5 & 6: Atmospheric Screening & PDF Executive Briefing States
  const [cloudMaskType, setCloudMaskType] = useState<'both' | 'scl' | 'qa60' | 'none'>('both');
  const [maskShadows, setMaskShadows] = useState(true);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [isImportingVector, setIsImportingVector] = useState(false);

  // Panels
  const [leftRailCollapsed, setLeftRailCollapsed] = useState(false);
  const [rightRailCollapsed, setRightRailCollapsed] = useState(true);
  const [rightTab, setRightTab] = useState<'results' | 'layers'>('results');
  const [panelsReady, setPanelsReady] = useState(false);
  const [showImageOptions, setShowImageOptions] = useState(false);
  const [showMethod, setShowMethod] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tourOn, setTourOn] = useState(false);
  const [tourSeen, setTourSeen] = useState(false);
  const monitorStore = useMonitors(monitorOpen);

  // GEE Tile URLs from API
  const [tileUrls, setTileUrls] = useState<{
    trueColor?: string;
    falseColor?: string;
    ndvi?: string;
    classified?: string;
    confidence?: string;
    slope?: string;
    elevation?: string;
    hillshade?: string;
    ndbi?: string;
    mndwi?: string;
    nbr?: string;
    sar?: string;
    landsatTrueColor?: string;
    landsatFalseColor?: string;
    landsatNdvi?: string;
    changeYear?: string;
    changeMagnitude?: string;
    climateTemp?: string;
    climatePrecip?: string;
    climateSoil?: string;
  }>({});

  // Roadmap Items State
  // Item 1: User Custom Training Polygons
  const [customTrainingData, setCustomTrainingData] = useState<any | null>(null);
  const [showCustomTrainingModal, setShowCustomTrainingModal] = useState(false);

  // Item 2: ERA5-Land Climate Context
  const [climateData, setClimateData] = useState<ClimateContextData | null>(null);
  const [loadingClimate, setLoadingClimate] = useState(false);
  const [activeClimateOverlay, setActiveClimateOverlay] = useState<'temp' | 'precip' | 'soil' | null>(null);

  // Item 4: Cloud Projects & Shareable Permalinks
  const [showProjectShareModal, setShowProjectShareModal] = useState(false);

  const customTrainingCount = useMemo(() => {
    if (!customTrainingData) return 0;
    const feats = customTrainingData.type === 'FeatureCollection' ? customTrainingData.features : [customTrainingData];
    return feats ? feats.length : 0;
  }, [customTrainingData]);

  // Classification Results
  const [statistics, setStatistics] = useState<Record<string, ClassData> | undefined>(undefined);
  const [totalAreaHa, setTotalAreaHa] = useState<number | undefined>(undefined);

  // UI States
  const [geeConnected, setGeeConnected] = useState<boolean | null>(null);
  const [stages, setStages] = useState<AnalysisStages | null>(null);
  const [analysisFailed, setAnalysisFailed] = useState(false);
  // Changing the area while a run is in flight makes its answer obsolete
  const runId = useRef(0);
  const [downloading, setDownloading] = useState(false);
  const [isStudyAreaModalOpen, setIsStudyAreaModalOpen] = useState(false);
  const [savedWorkspaces, setSavedWorkspaces] = useSavedWorkspaces();
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [isWorkspaceLibraryOpen, setIsWorkspaceLibraryOpen] = useState(false);
  const [errorMessage, setErrorMessageRaw] = useState<string | null>(null);
  // Translate browser-level network failures ("Failed to fetch", "Load failed", …) into plain language.
  const setErrorMessage = useCallback((msg: string | null) => setErrorMessageRaw(humanizeError(msg)), []);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const dismissError = useCallback(() => setErrorMessage(null), [setErrorMessage]);
  const dismissSuccess = useCallback(() => setSuccessMessage(null), []);
  const [processingTime, setProcessingTime] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
      setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 150);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Below 1024 px the panels are drawers over the map, so they start closed
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window width is only known in the browser
    if (window.innerWidth < 1024) setLeftRailCollapsed(true);
    try { setTourSeen(!!localStorage.getItem(TOUR_KEY)); } catch {}
    // Drawers stay hidden (and untransitioned) until the collapsed state above has painted.
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setPanelsReady(true));
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const isPhone = () => window.innerWidth < 1024;
  /** Open one side panel. Where there is no room for both, the other one folds. */
  const showPanel = useCallback((panel: 'setup' | 'results' | 'layers' | 'map') => {
    const roomy = window.innerWidth >= 1360;
    if (panel === 'map') {
      setLeftRailCollapsed(true);
      setRightRailCollapsed(true);
    } else if (panel === 'setup') {
      setLeftRailCollapsed(false);
      if (!roomy) setRightRailCollapsed(true);
    } else {
      setRightTab(panel);
      setRightRailCollapsed(false);
      if (!roomy) setLeftRailCollapsed(true);
    }
  }, []);

  const toggleMapFullscreen = () => {
    window.dispatchEvent(new CustomEvent('map-toggle-fullscreen'));
  };


  const dateProblem = !startDate || !endDate || startDate >= endDate ? 'The end date has to come after the start date.' : null;
  const overLimit = aoiAreaHa !== null && aoiAreaHa > MAX_AOI_HA;
  const sensorLabel = SENSOR_LABELS[selectedSensor];

  /** Everything sent with a classification except its area and dates */
  const classifierSettings = useMemo(() => ({
    cloud_cover: cloudCover,
    num_trees: numTrees,
    sample_points: samplePoints,
    model_type: modelType,
    cloud_mask_type: cloudMaskType,
    mask_shadows: maskShadows,
    use_sar_fusion: useSarFusion,
    sensor: selectedSensor,
    custom_training_data: customTrainingData || undefined,
  }), [cloudCover, numTrees, samplePoints, modelType, cloudMaskType, maskShadows, useSarFusion, selectedSensor, customTrainingData]);
  const settingsKey = JSON.stringify([startDate, endDate, classifierSettings]);

  /**
   * The dates and settings behind the result on screen. The form can change after a run, so anything
   * that describes or exports the result uses these. Without a result, they are the form's own.
   */
  const made = useMemo(() => {
    const [start, end, settings] = (statistics && resultSettings
      ? JSON.parse(resultSettings)
      : [startDate, endDate, classifierSettings]) as [string, string, typeof classifierSettings];
    return {
      start, end, settings,
      period: `${start} to ${end}`,
      sensorLabel: SENSOR_LABELS[settings.sensor],
      modelLabel: MODEL_LABELS[settings.model_type],
    };
  }, [statistics, resultSettings, startDate, endDate, classifierSettings]);

  // Read URL query parameters on mount to restore analysis state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const startParam = params.get('start');
    const endParam = params.get('end');
    const modelParam = params.get('model');
    const layerParam = params.get('layer');
    const sarParam = params.get('sar');
    const sensorParam = params.get('sensor');
    if (sensorParam === 'landsat') setSelectedSensor('landsat');

    if (startParam) setStartDate(startParam);
    if (endParam) setEndDate(endParam);
    if (modelParam && ['random_forest', 'dynamic_world', 'deep_learning'].includes(modelParam)) {
      setModelType(modelParam as any);
    }
    if (sarParam === '1') setUseSarFusion(true);
    if (layerParam && ['none', 'true_color', 'false_color', 'ndvi', 'classified', 'slope', 'elevation', 'hillshade', 'ndbi', 'mndwi', 'nbr', 'sar'].includes(layerParam)) {
      setActiveLayer(layerParam as any);
    }
  }, []);

  const selectLocation = (location: LocationSuggestion) => {
    setSelectedLocation(location);
    setLocationQuery(location.label);
    setLocationSuggestions([]);
    setMapCenter([location.lat, location.lng]);
    setMapZoom(getLocationZoom(location.type));
    setDismissedInvite(true);
  };

  const handleSearchSubmit = async () => {
    const query = locationQuery.trim();
    if (!query) return;
    const ready = coordinateSuggestion(query) ?? locationSuggestions[0];
    if (ready) {
      selectLocation(ready);
      return;
    }
    setLocationLoading(true);
    try {
      const [first] = await searchPlaces(query, undefined, 1);
      if (first) selectLocation(first);
      else setErrorMessage(`No place found for “${query}”. Try a nearby town or paste coordinates.`);
    } catch (e) {
      setErrorMessage((e as Error).message);
    } finally {
      setLocationLoading(false);
    }
  };

  const handleMapNoteAdd = useCallback((lat: number, lng: number) => {
    const nextIndex = mapNotes.length + 1;
    setMapNotes(prev => [
      ...prev,
      {
        id: `note-${Date.now()}`,
        title: `Note ${nextIndex}`,
        body: noteDraft.trim() || 'Field observation',
        lat,
        lng,
      },
    ]);
  }, [mapNotes.length, noteDraft]);

  /** Switch the active map tool. Picking the active one again puts it down. */
  const pickTool = (tool: MapTool) => {
    const next: MapTool = tool === activeTool && tool !== 'rect' && tool !== 'poly' ? 'pan' : tool;
    if (next === 'correct' && !tileUrls.classified) {
      setErrorMessage('Analyse the area first. Then you can correct what the map got wrong.');
      return;
    }
    setDismissedInvite(true);
    setActiveTool(next);
    if (next === 'correct') { setActiveLayer('classified'); setConfidenceVisible(false); }
    const drawing: Partial<Record<MapTool, string>> = { rect: 'rectangle', poly: 'polygon', text: 'text', edit: 'edit' };
    // Always stop whatever drawing mode was on before starting another
    window.dispatchEvent(new CustomEvent('map-tool-pan'));
    if (drawing[next]) window.dispatchEvent(new CustomEvent(`map-tool-${drawing[next]}`));
    if (isPhone()) showPanel('map');
  };

  const addCorrection = useCallback((c: Correction) => setCorrections((all) => [...all, c]), []);

  const clearArea = () => {
    handleAOIDrawn([]);
    window.dispatchEvent(new CustomEvent('map-tool-clear'));
    setActiveTool('pan');
    setSelectedLocation(null);
    setLocationQuery('');
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {}
  };

  // Suggestions under the place search box
  useEffect(() => {
    const query = locationQuery.trim();
    const typed = coordinateSuggestion(query);
    const idle = typed || query.length < 3 || query === selectedLocation?.label;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (idle) {
        setLocationSuggestions(typed ? [typed] : []);
        return;
      }
      setLocationLoading(true);
      try {
        setLocationSuggestions(await searchPlaces(query, controller.signal));
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setErrorMessage((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setLocationLoading(false);
      }
    }, idle ? 0 : 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setLocationLoading(false);
    };
  }, [locationQuery, selectedLocation, setErrorMessage]);

  // Check GEE Connection on mount
  useEffect(() => {
    let isMounted = true;

    fetch(`${API_BASE}/api/status`)
      .then(res => {
        if (!res.ok) {
          throw new Error(`Backend status check failed with ${res.status}`);
        }
        return res.json();
      })
      .then(data => {
        if (!isMounted) return;
        setGeeConnected(data.gee_connected);
        if (!data.gee_connected) {
          setErrorMessage("The analysis server is up, but Google Earth Engine isn't authorised yet. Imagery requests will fail until its credentials are configured.");
        }
      })
      .catch((error) => {
        if (!isMounted) return;
        console.error("Backend status check failed:", error);
        setGeeConnected(false);
        setErrorMessage("The analysis server isn't reachable. You can still draw an area and explore the map; imagery and classification will resume once it's back online.");
      });

    return () => {
      isMounted = false;
    };
  }, [setErrorMessage]);

  // Handle Drawn AOI Polygon
  const handleAOIDrawn = useCallback((drawnCoords: number[][]) => {
    runId.current += 1;
    setStages(null);
    setCoords(drawnCoords);
    setErrorMessage(null);
    setSuccessMessage(null);
    // Results belong to one outline, so a new one starts clean
    setTileUrls({});
    setStatistics(undefined);
    setTotalAreaHa(undefined);
    setActiveLayer('none');
    setActiveTool('pan');
    setConfidenceVisible(false);
    setConfidence(null);
    setResultMeta(null);
    setResultSettings(null);
    setCorrections([]);
    setProcessingTime(null);
    setBuildingFootprints(null);
    setBuildingStats(null);
    setImageQuality(null);
    setWaterDynamicsData(null);
    setTerrainData(null);
    setSpectralData(null);
    setClimateData(null);
    setChangeDetectionData(null);
    setElevationProfileData(null);

    if (drawnCoords.length === 0) {
      setAoiAreaHa(null);
      return;
    }
    const area = calculateAOIArea(drawnCoords);
    setAoiAreaHa(area);
    const lats = drawnCoords.map(c => c[1]);
    const lngs = drawnCoords.map(c => c[0]);
    // The map frames the outline itself; this is only the remembered centre point
    setMapCenter([(Math.max(...lats) + Math.min(...lats)) / 2, (Math.max(...lngs) + Math.min(...lngs)) / 2]);
    setDismissedInvite(true);
    if (area > MAX_AOI_HA) {
      setErrorMessage(`This area is ${Math.round(area).toLocaleString()} ha. The limit is ${MAX_AOI_HA.toLocaleString()} ha, so draw a smaller one.`);
    }
  }, [setErrorMessage]);

  const handleCreateAOIAtPoint = useCallback((lat: number, lng: number, sizeKm = 5) => {
    handleAOIDrawn(createBoundingBoxAOI(lat, lng, sizeKm));
  }, [handleAOIDrawn]);

  const startExample = useCallback(() => {
    setStartDate(EXAMPLE_AREA.start);
    setEndDate(EXAMPLE_AREA.end);
    // Plain random forest without radar is the quickest route to a first result
    setModelType('random_forest');
    setUseSarFusion(false);
    setSelectedSensor('sentinel_2');
    setSelectedLocation(null);
    setLocationQuery('');
    handleAOIDrawn(createBoundingBoxAOI(EXAMPLE_AREA.lat, EXAMPLE_AREA.lng, EXAMPLE_AREA.sizeKm));
    setAnalysisQueued(true);
  }, [handleAOIDrawn]);

  const startTour = () => {
    setTourOn(true);
    startExample();
  };
  const endTour = () => {
    setTourOn(false);
    setTourSeen(true);
    try {
      localStorage.setItem(TOUR_KEY, '1');
    } catch {}
  };

  // Shared links (?aoi=…) and the demo link (?example=lokoja) — read once on mount.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('example') === 'lokoja') {
      startExample();
      return;
    }
    const aoiParam = params.get('aoi');
    if (!aoiParam) return;
    try {
      const parsed = JSON.parse(aoiParam);
      if (Array.isArray(parsed) && parsed.length >= 3) handleAOIDrawn(parsed);
    } catch (e) {
      console.error('Failed to parse aoi param from URL', e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Single-key map tool shortcuts (shown in the toolbar tips). Held in a ref so the
  // listener below can stay mounted once and still call the current handlers.
  const shortcutRef = useRef<(key: string) => void>(() => {});
  useEffect(() => {
    shortcutRef.current = (key: string) => {
      const tool = (Object.keys(MAP_TOOLS) as MapTool[]).find((t) => MAP_TOOLS[t].key === key.toUpperCase());
      if (tool) {
        if (MAP_TOOLS[tool].needsArea && coords.length === 0) return;
        pickTool(tool);
      } else if (key.toLowerCase() === 'f') toggleMapFullscreen();
      else if (key === '0') window.dispatchEvent(new CustomEvent('map-fit-area'));
      else if (key === '+' || key === '=') window.dispatchEvent(new CustomEvent('map-zoom-in'));
      else if (key === '-') window.dispatchEvent(new CustomEvent('map-zoom-out'));
      else if (key === '/') setPaletteOpen(true);
      else if (key === 'Escape' && activeTool !== 'pan') pickTool('pan');
    };
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!document.querySelector('dialog[open]')) setPaletteOpen(true);
        return;
      }
      const typing = !!(e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]');
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector('dialog[open], .fixed.inset-0, .tour')) {
        if (e.key === '/') e.preventDefault();
        shortcutRef.current(e.key);
      }
      if (e.key === 'Escape') {
        setIsStudyAreaModalOpen(false);
        setIsSTACModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // ?panel=monitor is where alert emails point
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL is only known in the browser
    if (new URLSearchParams(window.location.search).get('panel') === 'monitor') setMonitorOpen(true);
  }, []);

  /** What a saved analysis, a shared project and the open session all have in common */
  const snapshot = {
    startDate, endDate, cloudCover, selectedSensor, modelType, numTrees, samplePoints, useSarFusion, activeLayer, tileUrls,
    statistics, totalAreaHa, confidence, resultMeta, resultSettings, corrections, mapCenter, mapZoom, aoiAreaHa, selectedLocation,
  };

  const restoreSnapshot = (ls: any) => {
    if (!ls) return;
    if (ls.startDate) setStartDate(ls.startDate);
    if (ls.endDate) setEndDate(ls.endDate);
    if (ls.cloudCover !== undefined) setCloudCover(ls.cloudCover);
    if (ls.selectedSensor) setSelectedSensor(ls.selectedSensor);
    if (ls.modelType) setModelType(ls.modelType);
    if (ls.numTrees) setNumTrees(ls.numTrees);
    if (ls.samplePoints) setSamplePoints(ls.samplePoints);
    if (ls.useSarFusion !== undefined) setUseSarFusion(ls.useSarFusion);
    if (ls.activeLayer) setActiveLayer(ls.activeLayer);
    if (ls.tileUrls) setTileUrls(ls.tileUrls);
    setConfidence(ls.confidence ?? null);
    setResultMeta(ls.resultMeta ?? null);
    setResultSettings(ls.resultSettings ?? null);
    setCorrections(ls.corrections ?? []);
    if (ls.totalAreaHa !== undefined) setTotalAreaHa(ls.totalAreaHa);
    if (ls.selectedLocation) setSelectedLocation(ls.selectedLocation);
    if (ls.statistics) {
      setStatistics(ls.statistics);
      if (window.innerWidth >= 1024) showPanel('results');
    }
  };

  // Keep the open session in this browser so a refresh does not lose it
  const sessionJson = coords.length > 0 ? JSON.stringify({ coords, ...snapshot }) : null;
  useEffect(() => {
    if (!sessionJson) return;
    try {
      localStorage.setItem(SESSION_KEY, sessionJson);
    } catch (err) {
      console.warn('Could not keep the session', err);
    }
  }, [sessionJson]);

  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const saved = localStorage.getItem(SESSION_KEY);
      // A link to an area or project wins over whatever was open last
      const linked = urlParams.has('project') || urlParams.has('example');
      const session = saved && !linked ? JSON.parse(saved) : null;
      const linkedArea = urlParams.get('aoi');
      const sameArea = (a: number[][]) => {
        try {
          const b: number[][] | null = linkedArea && JSON.parse(linkedArea);
          return !b || (a.length === b.length && a.every(([x, y], i) => Math.abs(x - b[i][0]) < 1e-4 && Math.abs(y - b[i][1]) < 1e-4));
        } catch { return true; }
      };
      if (session?.coords?.length > 0 && sameArea(session.coords)) {
        handleAOIDrawn(session.coords);
        restoreSnapshot(session);
      }

      // Check URL search parameters for shared cloud permalink (?project=prj_...)
      const projectId = urlParams.get('project');
      if (projectId) {
        fetch(`${API_BASE}/api/projects/${projectId}`)
          .then((res) => {
            if (res.ok) return res.json();
            throw new Error(`HTTP ${res.status}`);
          })
          .then((data) => {
            if (data) {
              handleLoadProject(data);
            }
          })
          .catch((e) => console.warn('Could not load project permalink:', e));
      }
    } catch (err) {
      console.warn('Auto-restore error', err);
    }
  }, []);

  const areaName = selectedLocation?.label.split(',')[0]
    ?? (Math.abs(mapCenter[0] - EXAMPLE_AREA.lat) < 0.001 && Math.abs(mapCenter[1] - EXAMPLE_AREA.lng) < 0.001 ? 'Lokoja' : `Area at ${formatLatLng(mapCenter[0], mapCenter[1], 2)}`);

  const handleSaveWorkspace = () => {
    const name = newWorkspaceName.trim() || areaName;
    setSavedWorkspaces(prev => [{
      id: `local-${Date.now()}`,
      name,
      updated_at: new Date().toISOString(),
      aoi_geojson: { type: 'Polygon', coordinates: coords },
      layer_state: snapshot,
    }, ...prev]);
    setSuccessMessage(`Saved “${name}” in this browser.`);
    setSaveModalOpen(false);
    setNewWorkspaceName('');
  };

  const handleRestoreWorkspace = (ws: any) => {
    const ring = ws.aoi_geojson?.coordinates;
    if (!Array.isArray(ring) || ring.length < 3) {
      setErrorMessage(`“${ws.name}” has no outline saved with it, so it cannot be opened.`);
      return;
    }
    handleAOIDrawn(ring);
    restoreSnapshot(ws.layer_state);
    setIsWorkspaceLibraryOpen(false);
  };

  const handleDeleteWorkspace = (id: string) => {
    setSavedWorkspaces(prev => prev.filter(w => w.id !== id));
  };

  // Handle Building Extraction
  const extractBuildingFootprints = async () => {
    if (coords.length === 0) {
      setErrorMessage('Draw an area on the map first.');
      return;
    }

    setExtractingBuildings(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/ai/extract-buildings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords,
          start_date: startDate,
          end_date: endDate,
          cloud_cover: cloudCover,
          regularize: true,
          min_building_area_m2: 40.0,
        }),
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || 'Building extraction failed.');
      }

      const data = await response.json();
      setBuildingFootprints(data);
      setBuildingStats(data.summary);
      setShowBuildingLayer(true);
    } catch (err: any) {
      console.error("Building extraction error:", err);
      setErrorMessage(err.message || "Failed to extract building footprints.");
    } finally {
      setExtractingBuildings(false);
    }
  };

  // Trigger Water Dynamics Analysis
  const triggerWaterDynamics = async () => {
    if (coords.length === 0) {
      setErrorMessage('Draw an area on the map first.');
      return;
    }
    setLoadingWaterDynamics(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/ai/water-dynamics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords,
          start_date: startDate,
          end_date: endDate,
          cloud_cover: cloudCover,
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Water dynamics analysis failed.");
      }
      const data = await response.json();
      setWaterDynamicsData(data);
    } catch (err: any) {
      setErrorMessage(err.message || "Water dynamics analysis failed.");
    } finally {
      setLoadingWaterDynamics(false);
    }
  };

  // Feature 1: Trigger Topographic & Terrain Slope Engine (DEM)
  const triggerAnalyzeTerrain = async () => {
    if (coords.length === 0) {
      setErrorMessage('Draw an area on the map first.');
      return;
    }
    setLoadingTerrain(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/terrain/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords,
          start_date: startDate,
          end_date: endDate,
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Topographic terrain analysis failed.");
      }
      const data = await response.json();
      setTerrainData(data);
      if (data.tile_urls) {
        setTileUrls(prev => ({
          ...prev,
          slope: data.tile_urls.slope,
          elevation: data.tile_urls.elevation,
          hillshade: data.tile_urls.hillshade,
        }));
        setActiveLayer('slope');
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Terrain analysis failed.");
    } finally {
      setLoadingTerrain(false);
    }
  };

  // Feature 1: Handle Elevation Profile Transect Line
  const handleTransectDrawn = async (lineCoords: number[][], startLocation?: string, endLocation?: string) => {
    setLoadingElevationProfile(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/terrain/elevation-profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          line_coords: lineCoords,
          num_samples: 80,
          start_location: startLocation || undefined,
          end_location: endLocation || undefined,
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Elevation profile calculation failed.");
      }
      const data = await response.json();
      setElevationProfileData(data);
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to compute elevation transect profile.");
    } finally {
      setLoadingElevationProfile(false);
    }
  };

  // Feature 2: Trigger Multispectral Indices Explorer (NDBI, MNDWI, NBR)
  const triggerAnalyzeSpectral = async () => {
    if (coords.length === 0) {
      setErrorMessage('Draw an area on the map first.');
      return;
    }
    setLoadingSpectral(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/spectral/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords,
          start_date: startDate,
          end_date: endDate,
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Multispectral index analysis failed.");
      }
      const data = await response.json();
      setSpectralData(data);
      setTileUrls(prev => ({
        ...prev,
        ndbi: data.ndbi?.tile_url,
        mndwi: data.mndwi?.tile_url,
        nbr: data.nbr?.tile_url,
      }));
      setActiveLayer('ndbi');
    } catch (err: any) {
      setErrorMessage(err.message || "Spectral analysis failed.");
    } finally {
      setLoadingSpectral(false);
    }
  };

  // Feature 2: Handle Spectral Inspector Pixel Inspection
  const handleSpectralInspect = async (lat: number, lng: number) => {
    setLoadingPixelInspect(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/spectral/inspect-pixel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat,
          lng,
          start_date: startDate,
          end_date: endDate,
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Pixel spectral inspection failed.");
      }
      const data: SpectralPixelData = await response.json();
      setSpectralPixelData(data);
    } catch (err: any) {
      setErrorMessage(err.message || "Pixel inspection failed.");
    } finally {
      setLoadingPixelInspect(false);
    }
  };

  // Feature 3: Handle Pixel Historical Timeline & Disturbance Extraction
  const handleTimelineInspect = async (lat: number, lng: number) => {
    setLoadingTimeline(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/timeseries/pixel-history`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat,
          lng,
          start_year: 2021,
          end_year: 2025,
          interval: 'quarterly',
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Pixel timeline analysis failed.");
      }
      const data: PixelTimelineData = await response.json();
      setTimelineData(data);
    } catch (err: any) {
      setErrorMessage(err.message || "Timeline extraction failed.");
    } finally {
      setLoadingTimeline(false);
    }
  };

  // Feature 4: Handle Multi-Temporal Disturbance & Trend Break Analysis (LandTrendr)
  const handleAnalyzeChange = async (
    indexName: string = 'nbr',
    sensitivity: string = 'moderate',
    sYear: number = 2020,
    eYear: number = 2024
  ) => {
    if (coords.length === 0) {
      setErrorMessage('Draw an area on the map first.');
      return;
    }

    setLoadingChangeDetection(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/change/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords,
          start_year: sYear,
          end_year: eYear,
          index_name: indexName,
          sensitivity: sensitivity
        }),
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || 'Change detection analysis failed.');
      }

      const data: ChangeDetectionData = await response.json();
      setChangeDetectionData(data);
      setTileUrls(prev => ({
        ...prev,
        changeYear: data.tile_urls?.onset_year,
        changeMagnitude: data.tile_urls?.magnitude,
      }));
      setActiveLayer('change_year');
    } catch (err: any) {
      setErrorMessage(err.message || 'Disturbance analysis failed.');
    } finally {
      setLoadingChangeDetection(false);
    }
  };

  // Roadmap Item 2: Fetch ERA5 Climate Reanalysis Context
  const fetchClimateContext = async () => {
    if (coords.length === 0) {
      setErrorMessage('Draw an area on the map first.');
      return;
    }
    setLoadingClimate(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`${API_BASE}/api/climate/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords,
          start_date: startDate,
          end_date: endDate,
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "ERA5 Climate analysis failed.");
      }
      const data: ClimateContextData = await response.json();
      setClimateData(data);
      setTileUrls(prev => ({
        ...prev,
        climateTemp: data.temperature_tile_url,
        climatePrecip: data.precipitation_tile_url,
        climateSoil: data.soil_moisture_tile_url,
      }));
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to analyze ERA5 climate context.");
    } finally {
      setLoadingClimate(false);
    }
  };

  const handleToggleClimateOverlay = (overlay: 'temp' | 'precip' | 'soil' | null) => {
    setActiveClimateOverlay(overlay);
    if (!overlay) {
      if (activeLayer === 'climate_temp' || activeLayer === 'climate_precip' || activeLayer === 'climate_soil') {
        setActiveLayer('true_color');
      }
      return;
    }
    if (overlay === 'temp') setActiveLayer('climate_temp');
    else if (overlay === 'precip') setActiveLayer('climate_precip');
    else if (overlay === 'soil') setActiveLayer('climate_soil');
  };

  // Roadmap Item 4: Load Cloud Project State from permalink
  const handleLoadProject = (projectData: any) => {
    if (!projectData) return;
    try {
      const aoi = projectData.aoi_geojson;
      if (aoi) {
        let polyCoords: number[][] = [];
        if (aoi.type === 'Polygon' && Array.isArray(aoi.coordinates)) {
          polyCoords = aoi.coordinates[0];
        } else if (aoi.type === 'FeatureCollection' && aoi.features?.[0]?.geometry?.coordinates) {
          polyCoords = aoi.features[0].geometry.coordinates[0];
        } else if (Array.isArray(aoi)) {
          polyCoords = aoi;
        }
        if (polyCoords.length >= 3) {
          handleAOIDrawn(polyCoords);
        }
      }

      restoreSnapshot(projectData.layer_state);
      setSuccessMessage(`Opened “${projectData.title}”.`);
    } catch (err: any) {
      console.warn("Could not load project:", err);
      setErrorMessage(`Failed to restore project: ${err.message}`);
    }
  };

  // Handle Vector File Upload (GeoJSON, KML, KMZ, Shapefile .zip, GPX)
  const handleVectorUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImportingVector(true);
    setErrorMessage(null);
    try {
      const result = await parseVectorFile(file);
      if (result.coordinates && result.coordinates.length >= 3) {
        handleAOIDrawn(result.coordinates);
        setSuccessMessage(`Imported the outline from ${file.name}.`);
      } else {
        throw new Error(`Could not extract valid polygon coordinates from "${file.name}".`);
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to parse vector file.");
    } finally {
      setIsImportingVector(false);
      e.target.value = '';
    }
  };

  /** Cloud-free imagery for the area and dates */
  const loadImagery = async (isCurrent: () => boolean) => {
    const window = { coords, start_date: startDate, end_date: endDate };
    if (selectedSensor === 'landsat') {
      const d = await api<Record<string, string>>('/api/landsat/map-id', { body: { ...window, cloud_percentage: cloudCover } });
      if (!isCurrent()) return;
      const trueColor = d.true_color_url || d.true_color_tile_url;
      const falseColor = d.false_color_url || d.false_color_tile_url;
      const ndvi = d.ndvi_url || d.ndvi_tile_url;
      setTileUrls(prev => ({ ...prev, trueColor, falseColor, ndvi, landsatTrueColor: trueColor, landsatFalseColor: falseColor, landsatNdvi: ndvi }));
    } else {
      const d = await api<Record<string, string>>('/api/gee/map-id', {
        body: { ...window, cloud_cover: cloudCover, cloud_mask_type: cloudMaskType, mask_shadows: maskShadows },
      });
      if (!isCurrent()) return;
      setTileUrls(prev => ({ ...prev, trueColor: d.true_color_tile_url, falseColor: d.false_color_tile_url, ndvi: d.ndvi_tile_url, sar: d.sar_tile_url }));
      // Nice to know, never worth an error of its own
      api<NonNullable<typeof imageQuality>>('/api/ai/quality-assessment', { body: { ...window, cloud_cover: cloudCover } })
        .then((q) => { if (isCurrent()) setImageQuality(q); })
        .catch(() => {});
    }
  };

  /** Imagery and land cover in one go. The image shows as soon as it is ready; the class map replaces it. */
  const analyse = async (withCorrections: Correction[] = corrections) => {
    if (coords.length === 0) { setErrorMessage('Draw an area on the map first.'); return; }
    if (overLimit) { setErrorMessage(`This area is over the ${MAX_AOI_HA.toLocaleString()} ha limit. Draw a smaller one.`); return; }
    if (dateProblem) { setErrorMessage(dateProblem); return; }

    // Dynamic World is a ready-made map, so there is nothing for corrections to teach
    const settings = withCorrections.length && modelType === 'dynamic_world' ? { ...classifierSettings, model_type: 'random_forest' as const } : classifierSettings;
    if (settings !== classifierSettings) setModelType('random_forest');

    runId.current += 1;
    const id = runId.current;
    const isCurrent = () => runId.current === id;
    // eslint-disable-next-line react-hooks/purity -- analyse only runs from handlers and a queued effect
    const started = performance.now();
    const hadImage = !!tileUrls.trueColor && withCorrections.length > 0;

    setErrorMessage(null);
    setSuccessMessage(null);
    setAnalysisFailed(false);
    setConfidenceVisible(false);
    setActiveTool('pan');
    setStages({ imagery: hadImage ? 'done' : 'running', classify: 'running' });
    if (isPhone()) showPanel('map');
    else showPanel('results');
    window.dispatchEvent(new CustomEvent('map-fit-area', { detail: { force: true } }));

    let classified = false;
    const imagery = hadImage ? Promise.resolve() : loadImagery(isCurrent)
      .then(() => {
        if (!isCurrent()) return;
        setStages(prev => prev && { ...prev, imagery: 'done' });
        if (!classified) setActiveLayer('true_color');
      })
      .catch((e: Error) => {
        if (!isCurrent()) return;
        setStages(prev => prev && { ...prev, imagery: 'failed' });
        setErrorMessage(e.message);
      });

    const classify = api<ResultMeta & {
      tile_url: string; confidence_tile_url: string; confidence: Confidence; statistics: Record<string, ClassData>; total_area_ha: number;
    }>('/api/gee/classify', {
      body: { ...settings, coords, start_date: startDate, end_date: endDate, corrections: withCorrections.length ? withCorrections : undefined },
    }).then((d) => {
      if (!isCurrent()) return;
      classified = true;
      const { tile_url, confidence_tile_url, confidence: conf, statistics: stats, total_area_ha, ...meta } = d;
      setTileUrls(prev => ({ ...prev, classified: tile_url, confidence: confidence_tile_url }));
      setConfidence(conf);
      setStatistics(stats);
      setTotalAreaHa(total_area_ha);
      setResultMeta(meta);
      setResultSettings(JSON.stringify([startDate, endDate, settings]));
      setActiveLayer('classified');
      setProcessingTime(Math.round((performance.now() - started) / 1000));
      if (withCorrections.length && meta.corrections_matched != null) {
        const n = withCorrections.length;
        setSuccessMessage(`${meta.corrections_matched} of ${n} corrected ${n === 1 ? 'spot now matches' : 'spots now match'}.`);
      }
    }).catch((e: Error) => {
      if (!isCurrent()) return;
      setStages(prev => prev && { ...prev, classify: 'failed' });
      setAnalysisFailed(true);
      const oneClass = /only one class|single land cover class|homogeneous/i.test(e.message);
      setErrorMessage(oneClass
        ? 'Only one kind of land cover was found, and the classifier needs at least two to learn from. Make the area larger, or draw it across a boundary such as a shore or a town edge.'
        : e.message);
    });

    await Promise.all([imagery, classify]);
    if (!isCurrent()) return;
    setStages(null);
    // Centre the finished map unless the user has moved it to look at something
    window.dispatchEvent(new CustomEvent('map-fit-area', { detail: { force: false } }));
  };

  // Handle Dynamic Downloads
  const triggerDownload = async (downloadFormat: DownloadFormat) => {
    if (coords.length === 0) {
      setErrorMessage('Draw an area on the map first.');
      return;
    }

    if (downloadFormat === 'ipynb') {
      try {
        const notebookJson = generateJupyterNotebook({
          title: selectedLocation?.label ? `Study Area: ${selectedLocation.label.split(',')[0]}` : `GeoClass Analysis ${made.start}`,
          coords,
          aoiAreaHa,
          startDate: made.start,
          endDate: made.end,
          cloudCover: made.settings.cloud_cover,
          selectedSensor: made.settings.sensor,
          statistics,
          mapCenter,
          mapZoom
        });
        const blob = new Blob([notebookJson], { type: 'application/x-ipynb+json' });
        const filename = `geoclass-study-area-${made.start}-to-${made.end}.ipynb`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setSuccessMessage('Notebook saved. Open it in JupyterLab, Colab or VS Code.');
      } catch (err: any) {
        setErrorMessage(err.message || "Failed to generate Jupyter Notebook.");
      }
      return;
    }

    setDownloading(true);
    setErrorMessage(null);

    try {
      const response = await fetch(`${API_BASE}/api/gee/download-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...made.settings, coords, start_date: made.start, end_date: made.end, corrections: corrections.length ? corrections : undefined, export_format: downloadFormat })
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Failed to generate download packet.");
      }

      const data = await response.json();

      if (downloadFormat === 'geojson') {
        const blob = new Blob([JSON.stringify(data.geojson_data, null, 2)], { type: 'application/geo+json' });
        const filename = `geoclass-aoi-${made.start}-to-${made.end}.geojson`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setSuccessMessage('GeoJSON saved.');
      } else if (downloadFormat === 'kmz') {
        if (!data.kmz_base64) {
          throw new Error("Backend was unable to bundle the 3D classification raster into the KMZ archive. Please verify server connection.");
        }
        // Decode base64 KMZ archive (bundles doc.kml and classification raster image locally)
        const binaryStr = atob(data.kmz_base64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'application/vnd.google-earth.kmz' });
        const filename = `geoclass-aoi-${made.start}-to-${made.end}.kmz`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setSuccessMessage('KMZ saved. Open it in Google Earth.');
      } else if (downloadFormat === 'kml') {
        const kmlText = data.kml_data || "";
        const blob = new Blob([kmlText], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
        const filename = `geoclass-aoi-${made.start}-to-${made.end}.kml`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setSuccessMessage('KML saved.');
      } else if (data.download_url) {
        const a = document.createElement('a');
        a.href = data.download_url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.download = `geoclass-${downloadFormat === 'png' ? 'map' : 'classification'}-${made.start}.${downloadFormat === 'png' ? 'png' : 'tif'}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    } catch (e: any) {
      setErrorMessage(e.message || "An error occurred during file download.");
    } finally {
      setDownloading(false);
    }
  };

  // Feature 5: Automated PDF Executive Summary Briefing Generator
  const triggerPdfBriefing = async () => {
    if (coords.length === 0 || !statistics) {
      setErrorMessage("Analyse the area first, then make the briefing.");
      return;
    }

    setGeneratingPdf(true);
    setErrorMessage(null);

    try {
      const response = await fetch(`${API_BASE}/api/export/pdf-briefing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coords,
          statistics,
          total_area_ha: totalAreaHa || (aoiAreaHa || 0),
          start_date: made.start,
          end_date: made.end,
          cloud_cover: made.settings.cloud_cover,
          model_type: made.settings.model_type,
          cloud_mask_type: made.settings.cloud_mask_type,
          location_name: selectedLocation?.label || areaName,
          sensor_label: made.sensorLabel,
          model_label: made.modelLabel,
          scale_m: resultMeta?.scale_m,
          confidence_mean: confidence?.mean
        })
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Failed to generate executive PDF briefing.");
      }

      const blob = await response.blob();
      const filename = `GeoClass_Executive_Briefing_${made.start}_to_${made.end}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuccessMessage('PDF briefing saved.');
    } catch (err: any) {
      console.error("PDF Briefing Error:", err);
      setErrorMessage(err.message || "Failed to generate PDF briefing.");
    } finally {
      setGeneratingPdf(false);
    }
  };

  const layerStack = [
    {
      key: 'true_color' as const,
      label: 'True color',
      sub: 'As the eye sees it',
      thumbnail: '/layer-thumbnails/true_color.png',
      hasUrl: !!tileUrls.trueColor,
    },
    {
      key: 'false_color' as const,
      label: 'False color',
      sub: 'Near infrared, plants in red',
      thumbnail: '/layer-thumbnails/false_color.png',
      hasUrl: !!tileUrls.falseColor,
    },
    {
      key: 'ndvi' as const,
      label: 'Vegetation',
      sub: 'NDVI index',
      thumbnail: '/layer-thumbnails/vegetation.png',
      hasUrl: !!tileUrls.ndvi,
    },
    {
      key: 'classified' as const,
      label: 'Land cover',
      sub: 'Classified result',
      thumbnail: '/layer-thumbnails/land_cover.png',
      hasUrl: !!tileUrls.classified,
    },
    {
      key: 'slope' as const,
      label: 'Slope',
      sub: 'Copernicus 30 m elevation, degrees',
      thumbnail: '/layer-thumbnails/slope_stability.png',
      hasUrl: !!tileUrls.slope,
    },
    {
      key: 'elevation' as const,
      label: 'Elevation',
      sub: 'Copernicus 30 m',
      thumbnail: '/layer-thumbnails/digital_elevation.png',
      hasUrl: !!tileUrls.elevation,
    },
    {
      key: 'hillshade' as const,
      label: 'Hillshade',
      sub: 'Shaded relief, 30 m',
      thumbnail: '/layer-thumbnails/terrain_hillshade.png',
      hasUrl: !!tileUrls.hillshade,
    },
    {
      key: 'ndbi' as const,
      label: 'Built-up (NDBI)',
      sub: 'Urban index',
      thumbnail: '/layer-thumbnails/built_up.png',
      hasUrl: !!tileUrls.ndbi,
    },
    {
      key: 'mndwi' as const,
      label: 'Water (MNDWI)',
      sub: 'Water features',
      thumbnail: '/layer-thumbnails/water.png',
      hasUrl: !!tileUrls.mndwi,
    },
    {
      key: 'nbr' as const,
      label: 'Burn ratio (NBR)',
      sub: 'Burn severity',
      thumbnail: '/layer-thumbnails/burn_ratio.png',
      hasUrl: !!tileUrls.nbr,
    },
    {
      key: 'sar' as const,
      label: 'Radar',
      sub: 'Sentinel-1, sees through cloud',
      thumbnail: '/layer-thumbnails/sar_radar.png',
      hasUrl: !!tileUrls.sar,
    },
    {
      key: 'landsat_true_color' as const,
      label: 'Landsat true color',
      sub: 'Landsat 8/9, 30 m',
      thumbnail: '/layer-thumbnails/landsat_rgb.png',
      hasUrl: !!tileUrls.landsatTrueColor,
    },
  ];

  // One overlay at a time; picking the active one again turns it off
  const selectLayer = (key: string) => {
    setConfidenceVisible(false);
    setActiveLayer(key === activeLayer ? 'none' : key as typeof activeLayer);
  };

  /** What has to run before a given layer has tiles to show. */
  const layerLoader = (key: string): { run: () => void; busy: boolean } => {
    if (['slope', 'elevation', 'hillshade'].includes(key)) return { run: triggerAnalyzeTerrain, busy: loadingTerrain };
    if (['ndbi', 'mndwi', 'nbr'].includes(key)) return { run: triggerAnalyzeSpectral, busy: loadingSpectral };
    if (key === 'landsat_true_color' && selectedSensor !== 'landsat') {
      return {
        run: () => {
          setSelectedSensor('landsat');
          setShowImageOptions(true);
          showPanel('setup');
          setSuccessMessage('Satellite set to Landsat. Run the analysis again to load this layer.');
        },
        busy: false,
      };
    }
    return { run: () => analyse(), busy: !!stages };
  };

  // Keep the address bar in sync with the current area and dates so the URL itself
  // is a shareable link to this view (read back by the ?aoi= handler on load).
  useEffect(() => {
    if (analysisQueued) return;
    const url = new URL(window.location.href);
    if (coords.length >= 3) {
      const compact = coords.map(([x, y]) => [Number(x.toFixed(5)), Number(y.toFixed(5))]);
      url.searchParams.set('aoi', JSON.stringify(compact));
      url.searchParams.set('start', startDate);
      url.searchParams.set('end', endDate);
      if (selectedSensor !== 'sentinel_2') url.searchParams.set('sensor', selectedSensor);
      else url.searchParams.delete('sensor');
    } else {
      ['aoi', 'start', 'end', 'sensor'].forEach((k) => url.searchParams.delete(k));
    }
    url.searchParams.delete('example');
    url.searchParams.delete('panel');
    window.history.replaceState(window.history.state, '', url.toString());
  }, [coords, startDate, endDate, selectedSensor, analysisQueued]);

  // Run a queued analysis once its area and dates are in state
  useEffect(() => {
    if (!analysisQueued || coords.length === 0) return;
    setAnalysisQueued(false);
    void analyse([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisQueued, coords]);

  const extras: ExtraAnalysis[] = [
    { id: 'terrain', label: 'Terrain and slope', busy: loadingTerrain, run: triggerAnalyzeTerrain, result: terrainData && `${terrainData.elevation.relief_m} m of relief, mean slope ${terrainData.slope.mean_deg}°` },
    { id: 'water', label: 'Water through the year', busy: loadingWaterDynamics, run: triggerWaterDynamics, result: waterDynamicsData && `Up to ${waterDynamicsData.max_water_extent_ha} ha in ${waterDynamicsData.year}` },
    { id: 'buildings', label: 'Building outlines', busy: extractingBuildings, run: extractBuildingFootprints, result: buildingStats && `${buildingStats.building_count.toLocaleString()} buildings, ${buildingStats.total_footprint_ha} ha` },
    { id: 'spectral', label: 'Built-up, water and burn indices', busy: loadingSpectral, run: triggerAnalyzeSpectral, result: spectralData && `${spectralData.ndbi.built_percentage}% built-up signal, ${spectralData.mndwi.water_percentage}% water` },
    { id: 'climate', label: 'Climate over the period', busy: loadingClimate, run: fetchClimateContext, result: climateData && `${climateData.mean_temperature_c} °C average, ${climateData.total_precipitation_mm} mm of rain` },
    { id: 'change', label: 'Vegetation loss since 2020', busy: loadingChangeDetection, run: () => { setShowChangePanel(true); if (!changeDetectionData) void handleAnalyzeChange(); }, result: changeDetectionData && `${changeDetectionData.total_disturbed_ha} ha disturbed` },
  ];

  const hasArea = coords.length > 0;
  const busy = !!stages;
  const canSwipe = layerStack.filter((l) => l.hasUrl).length >= 2;
  const stale = !!statistics && !!resultSettings && resultSettings !== settingsKey;
  const alertCount = (monitorStore.monitors ?? []).filter(hasUnseenAlert).length;
  const largest = statistics && Object.entries(statistics).sort((a, b) => b[1].area_ha - a[1].area_ha)[0];
  const pendingCorrections = corrections.length > 0 && resultMeta?.corrections_used !== corrections.length;

  const compareAreas = [
    ...(hasArea ? [{ id: 'current', name: `${areaName} (on the map)`, coords }] : []),
    ...savedWorkspaces.filter((w) => w.aoi_geojson?.coordinates?.length > 2).map((w) => ({ id: w.id, name: w.name, coords: w.aoi_geojson.coordinates })),
  ];

  const openCompare = () => {
    if (!hasArea) { setErrorMessage('Draw an area on the map first.'); return; }
    setCompareOpen(true);
  };

  const commands: Command[] = [
    ...(hasArea ? [{ id: 'analyse', group: 'Actions' as const, label: 'Analyse this area', hint: `${startDate} to ${endDate}`, keywords: 'run classify imagery', run: () => void analyse() }] : []),
    { id: 'compare', group: 'Actions', label: 'Compare dates or areas', keywords: 'change side by side', run: openCompare },
    { id: 'monitor', group: 'Actions', label: 'Watch for change', keywords: 'monitor alert schedule', run: () => setMonitorOpen(true) },
    ...(hasArea ? [
      { id: 'save', group: 'Actions' as const, label: 'Save this analysis', run: () => setSaveModalOpen(true) },
      { id: 'study', group: 'Actions' as const, label: 'Study area map', keywords: 'print cartography', run: () => setIsStudyAreaModalOpen(true) },
      { id: 'centre', group: 'Actions' as const, label: 'Centre the map on my area', hint: '0', run: () => { window.dispatchEvent(new CustomEvent('map-fit-area')); } },
      { id: 'clear', group: 'Actions' as const, label: 'Clear the area', run: clearArea },
    ] : []),
    ...(statistics ? [
      { id: 'report', group: 'Actions' as const, label: 'Full report', keywords: 'charts statistics metadata', run: () => setReportOpen(true) },
      { id: 'pdf', group: 'Actions' as const, label: 'PDF briefing', keywords: 'download export', run: triggerPdfBriefing },
      ...DOWNLOAD_FORMATS.map((f) => ({ id: `dl-${f.id}`, group: 'Actions' as const, label: `Download ${f.label}`, keywords: 'export save', run: () => void triggerDownload(f.id) })),
    ] : []),
    { id: 'example', group: 'Actions', label: 'Open the Lokoja example', keywords: 'demo nigeria', run: startExample },
    { id: 'tour', group: 'Actions', label: 'Show me around', keywords: 'tour help guide', run: startTour },
    { id: 'field-data', group: 'Actions', label: 'Use my own field samples', keywords: 'training ground truth', run: () => setShowCustomTrainingModal(true) },
    { id: 'saved', group: 'Actions', label: 'All saved analyses', run: () => setIsWorkspaceLibraryOpen(true) },
    ...(hasArea ? extras.map((x) => ({ id: `extra-${x.id}`, group: 'Tools' as const, label: x.label, keywords: 'analysis', run: x.run })) : []),
    ...(Object.keys(MAP_TOOLS) as MapTool[])
      .filter((t) => (!MAP_TOOLS[t].needsArea || hasArea) && (t !== 'swipe' || canSwipe) && (t !== 'correct' || !!tileUrls.classified))
      .map((t) => ({ id: `tool-${t}`, group: 'Tools' as const, label: MAP_TOOLS[t].label, hint: MAP_TOOLS[t].key, keywords: MAP_TOOLS[t].desc, run: () => { if (activeTool !== t) pickTool(t); } })),
    ...layerStack.map((l) => ({
      id: `layer-${l.key}`, group: 'Layers' as const, label: l.label, hint: l.hasUrl ? (activeLayer === l.key ? 'On the map' : l.sub) : 'Not loaded', keywords: l.sub,
      run: () => { if (l.hasUrl) { setConfidenceVisible(false); setActiveLayer(l.key); } else if (hasArea) layerLoader(l.key).run(); else setErrorMessage('Draw an area on the map first.'); },
    })),
    ...(tileUrls.confidence ? [{ id: 'layer-confidence', group: 'Layers' as const, label: 'Classifier confidence', run: () => setConfidenceVisible(true) }] : []),
    ...SAVED_AREAS.map((a: SavedArea) => ({ id: a.id, group: 'Saved analyses' as const, label: a.name, hint: 'Sample area', keywords: a.type, run: () => handleAOIDrawn(a.coords) })),
    ...savedWorkspaces.map((w) => ({
      id: w.id, group: 'Saved analyses' as const, label: w.name, hint: w.updated_at ? new Date(w.updated_at).toLocaleDateString() : undefined, run: () => handleRestoreWorkspace(w),
    })),
  ];

  const mobilePanel: MobilePanel = !leftRailCollapsed ? 'setup' : !rightRailCollapsed ? rightTab : 'map';
  const showInvite = !hasArea && !dismissedInvite && !selectedLocation && !locationQuery.trim() && !tourOn;

  return (
    <div className={`geo-app ${panelsReady ? 'is-ready' : ''}`}>
      <WorkstationHeader
        user={user}
        isAuthenticated={isAuthenticated}
        userDropdownOpen={userDropdownOpen}
        setUserDropdownOpen={setUserDropdownOpen}
        hasArea={hasArea}
        offline={geeConnected === false}
        savedCount={savedWorkspaces.length}
        alertCount={alertCount}
        onSearch={() => setPaletteOpen(true)}
        onOpenSaved={() => setIsWorkspaceLibraryOpen(true)}
        onOpenMonitor={() => setMonitorOpen(true)}
        onSave={() => setSaveModalOpen(true)}
        onShare={() => setShowProjectShareModal(true)}
        onLogout={() => {
          logout();
          router.push('/');
        }}
      />

      <div className="main-grid">
        {/* ---------- Set up: where, when, how ---------- */}
        <aside className={`rail rail-left ${leftRailCollapsed ? 'collapsed' : ''}`} aria-label="Set up the analysis" inert={leftRailCollapsed} data-tour="setup">
          <div className="rail-header">
            <h2>Set up</h2>
            <button type="button" className="gc-icon-btn" onClick={() => setLeftRailCollapsed(true)} aria-label="Fold this panel" title="Fold this panel"><PanelLeftClose /></button>
          </div>

          <div className="rail-scroll">
            <section className="panel-section">
              <h3 className="panel-subtitle">Area</h3>
              <div className="relative mt-2">
                <input
                  type="search"
                  className="gc-field w-full"
                  value={locationQuery}
                  onChange={(e) => setLocationQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSearchSubmit();
                    }
                  }}
                  placeholder="Search a place or coordinates"
                  aria-label="Search a place or coordinates"
                />
                {locationLoading && <Loader2 className="absolute right-2.5 top-2.5 w-4 h-4 animate-spin text-[#5E6963]" aria-label="Searching" />}
                {locationSuggestions.length > 0 && (
                  <ul className="suggestions">
                    {locationSuggestions.map((sug) => (
                      <li key={sug.id}><button type="button" onClick={() => selectLocation(sug)}>{sug.label}</button></li>
                    ))}
                  </ul>
                )}
              </div>

              {hasArea ? (
                <div className="area-card">
                  <div className="min-w-0 flex-1">
                    <b>{areaName}</b>
                    <span className={overLimit ? 'is-over' : undefined}>
                      {Math.round(aoiAreaHa ?? 0).toLocaleString()} ha{overLimit && `, over the ${MAX_AOI_HA.toLocaleString()} ha limit`}
                    </span>
                  </div>
                  <button type="button" className="gc-icon-btn" onClick={clearArea} aria-label="Clear this area" title="Clear this area"><Trash2 /></button>
                </div>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" className="gc-btn" onClick={() => pickTool('rect')} aria-pressed={activeTool === 'rect'}>Rectangle</button>
                  <button type="button" className="gc-btn" onClick={() => pickTool('poly')} aria-pressed={activeTool === 'poly'}>Free shape</button>
                  {selectedLocation && (
                    <button type="button" className="gc-btn col-span-2" onClick={() => handleCreateAOIAtPoint(selectedLocation.lat, selectedLocation.lng)}>Use 5 × 5 km around {selectedLocation.shortLabel}</button>
                  )}
                </div>
              )}
              <label className="file-link">
                <span>{isImportingVector ? 'Reading the file…' : 'Import a boundary file'}</span>
                <small>GeoJSON, KML, KMZ, GPX or zipped shapefile</small>
                <input type="file" accept=".geojson,.json,.kml,.kmz,.zip,.gpx" onChange={handleVectorUpload} disabled={isImportingVector} className="sr-only" />
              </label>
            </section>

            <section className="panel-section">
              <h3 className="panel-subtitle">Period</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="field"><span>From</span><input type="date" className="gc-field w-full" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
                <label className="field"><span>To</span><input type="date" className="gc-field w-full" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label>
              </div>
              {dateProblem && <p className="form-error" role="alert">{dateProblem}</p>}

              <button type="button" className="rail-disclosure" aria-expanded={showImageOptions} onClick={() => setShowImageOptions(!showImageOptions)}>
                <span>Imagery<small>{sensorLabel}, up to {cloudCover}% cloud</small></span>
                <ChevronDown />
              </button>
              {showImageOptions && (
                <div className="disclosure-body">
                  <label className="field"><span>Satellite</span>
                    <select className="gc-field w-full" value={selectedSensor} onChange={(e) => setSelectedSensor(e.target.value as typeof selectedSensor)}>
                      <option value="sentinel_2">Sentinel-2, 10 m</option>
                      <option value="landsat">Landsat 8/9, 30 m</option>
                    </select>
                  </label>
                  <label className="field"><span>Most cloud allowed per scene<output>{cloudCover}%</output></span>
                    <input type="range" min="0" max="100" value={cloudCover} onChange={(e) => setCloudCover(Number(e.target.value))} className="w-full" />
                  </label>
                  <label className="field"><span>Cloud removal</span>
                    <select className="gc-field w-full" value={cloudMaskType} onChange={(e) => setCloudMaskType(e.target.value as typeof cloudMaskType)}>
                      <option value="both">Strict, both cloud masks</option>
                      <option value="scl">Scene classification only</option>
                      <option value="qa60">QA60 band only</option>
                      <option value="none">None</option>
                    </select>
                  </label>
                  <button type="button" role="switch" aria-checked={maskShadows} onClick={() => setMaskShadows(!maskShadows)} className="gc-switch"><span>Remove cloud shadows</span><i aria-hidden="true" /></button>
                  <button type="button" className="gc-btn gc-btn-sm w-full" onClick={() => setIsSTACModalOpen(true)}>Browse individual scenes</button>
                </div>
              )}

              <button type="button" className="rail-disclosure" aria-expanded={showMethod} onClick={() => setShowMethod(!showMethod)}>
                <span>Method<small>{MODEL_LABELS[modelType]}{useSarFusion ? ', with radar' : ''}{customTrainingCount ? ', your samples' : ''}</small></span>
                <ChevronDown />
              </button>
              {showMethod && (
                <div className="disclosure-body">
                  <label className="field"><span>Classifier</span>
                    <select className="gc-field w-full" value={modelType} onChange={(e) => setModelType(e.target.value as typeof modelType)}>
                      {Object.entries(MODEL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                  </label>
                  {modelType !== 'dynamic_world' && (
                    <>
                      <label className="field"><span>Decision trees<output>{numTrees}</output></span>
                        <input type="range" min="10" max="250" step="10" value={numTrees} onChange={(e) => setNumTrees(Number(e.target.value))} className="w-full" />
                      </label>
                      <label className="field"><span>Sample points per class<output>{samplePoints}</output></span>
                        <input type="range" min="50" max="500" step="25" value={samplePoints} onChange={(e) => setSamplePoints(Number(e.target.value))} className="w-full" />
                      </label>
                      <button type="button" role="switch" aria-checked={useSarFusion} onClick={() => setUseSarFusion(!useSarFusion)} className="gc-switch"><span>Add Sentinel-1 radar<small>Helps where it is often cloudy. Slower.</small></span><i aria-hidden="true" /></button>
                      <button type="button" className="gc-btn gc-btn-sm w-full" onClick={() => setShowCustomTrainingModal(true)}>
                        {customTrainingCount ? `Your field samples (${customTrainingCount})` : 'Use my own field samples'}
                      </button>
                    </>
                  )}
                </div>
              )}
            </section>
          </div>

          <div className="rail-action">
            <button type="button" className="gc-btn gc-btn-primary w-full" disabled={!hasArea || busy || overLimit || !!dateProblem} onClick={() => void analyse()}>
              {busy ? 'Analysing…' : !hasArea ? 'Draw an area to begin' : statistics && !stale ? 'Analyse again' : 'Analyse this area'}
            </button>
          </div>
        </aside>

        {/* ---------- Map ---------- */}
        <main className="map-area">
          <div className="map-canvas">
            {leftRailCollapsed && (
              <button type="button" className="edge-tab edge-tab-left" onClick={() => showPanel('setup')}><span>Set up</span></button>
            )}
            {rightRailCollapsed && (
              <button type="button" className="edge-tab edge-tab-right" onClick={() => showPanel(rightTab)}><span>{rightTab === 'layers' ? 'Layers' : 'Results'}</span></button>
            )}

            <WorkstationToolstrip activeTool={activeTool} hasArea={hasArea} canSwipe={canSwipe} onTool={pickTool} onClear={clearArea} />
            <MapViewControls hasArea={hasArea} isFullscreen={isFullscreen} onToggleFullscreen={toggleMapFullscreen} />

            {/* Everything that talks to the user over the map shares one column, so these cards stack
                instead of landing on each other. */}
            <div className="map-dock" data-low={activeTool === 'correct' || undefined}>
              {showInvite && (
                <section className="map-card" aria-label="Getting started">
                  <button type="button" onClick={() => setDismissedInvite(true)} className="gc-icon-btn absolute top-2 right-2" aria-label="Dismiss"><X /></button>
                  <h2>Where do you want to look?</h2>
                  <p>Draw an area, search for a place, or see how it works on a real one.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => pickTool('rect')} className="gc-btn gc-btn-primary">Draw an area</button>
                    <button type="button" onClick={tourSeen ? startExample : startTour} className="gc-btn">{tourSeen ? 'Open the Lokoja example' : 'Show me around'}</button>
                  </div>
                </section>
              )}

              {errorMessage && <Notification type="error" message={errorMessage} onDismiss={dismissError} />}
              {successMessage && <Notification type="success" message={successMessage} onDismiss={dismissSuccess} />}

              {/* With the results panel folded (always so on phones) progress and the headline show here */}
              {rightRailCollapsed && stages && (
                <div className="map-card map-card-slim" role="status">
                  <span>{stages.imagery === 'running' ? 'Building a cloud-free image and classifying…' : 'Image ready. Classifying land cover…'}</span>
                  <div className="stage-bar" data-running><i /></div>
                </div>
              )}
              {rightRailCollapsed && !stages && largest && activeTool === 'pan' && (
                <button type="button" className="map-card map-card-slim is-button lg:hidden" onClick={() => showPanel('results')}>
                  <span>Mostly {largest[0].toLowerCase()}, {Math.round(largest[1].percentage)}%</span><b>See results</b>
                </button>
              )}

              {activeTool === 'rect' && <p className="map-hint">Click one corner of your area, then the opposite corner.</p>}
              {activeTool === 'poly' && <p className="map-hint">Click each corner. Click the first one again to finish.</p>}
              {activeTool === 'edit' && <p className="map-hint">Drag the corners. This clears the current result. <button type="button" onClick={() => pickTool('edit')}>Done</button></p>}
              {activeTool === 'spectral' && !spectralPixelData && <p className="map-hint">Click a spot to read its spectrum.</p>}
              {activeTool === 'timeline' && !timelineData && <p className="map-hint">Click a spot to see its history.</p>}
              {activeTool === 'text' && <p className="map-hint">Click the map and type your label.</p>}
              {activeTool === 'notes' && (
                <div className="map-hint">
                  <label className="flex items-center gap-2"><span className="shrink-0">Note</span><input className="gc-field min-w-0 flex-1" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} /></label>
                  <span className="mt-1.5 block">Click the map to pin it.</span>
                </div>
              )}

              {(activeTool === 'correct' || pendingCorrections) && !stages && (
                <section className="map-card correct-card" aria-label="Corrections">
                  <p>
                    {corrections.length === 0
                      ? 'Click a spot that has the wrong class.'
                      : <><b>{corrections.length} {corrections.length === 1 ? 'correction' : 'corrections'}.</b> {corrections.length < 5 ? 'A few more spots per class work better.' : 'Ready when you are.'}</>}
                  </p>
                  {corrections.length > 0 && (
                    <ul>
                      {corrections.map((c, i) => (
                        <li key={i}><button type="button" onClick={() => setCorrections((all) => all.filter((_, k) => k !== i))} aria-label={`Remove correction ${i + 1}, ${LULC_CLASS_NAMES[c.class_id]}`} title="Remove"><i style={{ background: LULC_COLORS[LULC_CLASS_NAMES[c.class_id]] }} />{LULC_CLASS_NAMES[c.class_id]}<X /></button></li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {pendingCorrections && <button type="button" className="gc-btn gc-btn-sm gc-btn-primary" onClick={() => void analyse()}>Run again with these</button>}
                    <button type="button" className="gc-btn gc-btn-sm" onClick={() => pickTool('correct')}>{activeTool === 'correct' ? 'Done' : 'Add more'}</button>
                  </div>
                </section>
              )}
            </div>

            <div className="map-footer">
              <span data-priority="1">{cursorCoords ? formatLatLng(cursorCoords.lat, cursorCoords.lng) : formatLatLng(mapCenter[0], mapCenter[1])}</span>
              <span className="ml-auto">{hasArea ? `${Math.round(aoiAreaHa ?? 0).toLocaleString()} ha` : 'No area drawn'}</span>
            </div>

            <div className="map-holder" data-tour="map">
              <MapComponent
                onAOIDrawn={handleAOIDrawn}
                onCursorMove={setCursorCoords}
                aoiCoords={coords}
                trueColorUrl={tileUrls.trueColor}
                falseColorUrl={tileUrls.falseColor}
                ndviUrl={tileUrls.ndvi}
                classifiedUrl={tileUrls.classified}
                opacity={opacity}
                activeLayer={activeLayer}
                mapCenter={mapCenter}
                mapZoom={mapZoom}
                searchLocation={selectedLocation}
                confidenceVisible={confidenceVisible}
                confidenceUrl={tileUrls.confidence}
                measurementMode={activeTool === 'measure'}
                noteMode={activeTool === 'notes'}
                notes={mapNotes}
                onNoteAdd={handleMapNoteAdd}
                swipeActive={activeTool === 'swipe'}
                onSwipeActiveChange={(on) => { if (!on) setActiveTool('pan'); }}
                correctMode={activeTool === 'correct'}
                corrections={corrections}
                onCorrectionAdd={addCorrection}
                buildingFootprintsGeoJSON={buildingFootprints}
                showBuildings={showBuildingLayer}
                onSetAOIAtPoint={handleCreateAOIAtPoint}
                slopeUrl={tileUrls.slope}
                elevationUrl={tileUrls.elevation}
                hillshadeUrl={tileUrls.hillshade}
                ndbiUrl={tileUrls.ndbi}
                mndwiUrl={tileUrls.mndwi}
                nbrUrl={tileUrls.nbr}
                sarUrl={tileUrls.sar}
                climateTempUrl={tileUrls.climateTemp}
                climatePrecipUrl={tileUrls.climatePrecip}
                climateSoilUrl={tileUrls.climateSoil}
                landsatTrueColorUrl={tileUrls.landsatTrueColor}
                landsatFalseColorUrl={tileUrls.landsatFalseColor}
                landsatNdviUrl={tileUrls.landsatNdvi}
                changeYearUrl={tileUrls.changeYear}
                changeMagnitudeUrl={tileUrls.changeMagnitude}
                spectralInspectorMode={activeTool === 'spectral'}
                onSpectralInspectorClick={handleSpectralInspect}
                inspectedSpectralCoord={spectralPixelData?.coordinate}
                timelineMode={activeTool === 'timeline'}
                onTimelineClick={handleTimelineInspect}
                inspectedTimelineCoord={timelineData?.coordinates}
                transectMode={activeTool === 'transect'}
                onTransectDrawn={handleTransectDrawn}
                elevationProfileData={elevationProfileData}
                onClearElevationProfile={() => setElevationProfileData(null)}
              />
            </div>

            {(spectralPixelData || loadingPixelInspect) && (
              <SpectralInspectorPanel data={spectralPixelData} loading={loadingPixelInspect} onClose={() => { setSpectralPixelData(null); setActiveTool('pan'); }} />
            )}
            {(timelineData || loadingTimeline) && (
              <PixelTimelinePanel data={timelineData} loading={loadingTimeline} onClose={() => { setTimelineData(null); setActiveTool('pan'); }} />
            )}
            {showChangePanel && (
              <ChangeDetectionPanel
                data={changeDetectionData}
                loading={loadingChangeDetection}
                onClose={() => setShowChangePanel(false)}
                onAnalyze={handleAnalyzeChange}
                onSelectLayer={(layerKey) => setActiveLayer(layerKey)}
                activeLayer={activeLayer}
              />
            )}
          </div>
        </main>

        {/* ---------- Results and layers ---------- */}
        <aside className={`rail rail-right ${rightRailCollapsed ? 'collapsed' : ''}`} aria-label="Results and layers" inert={rightRailCollapsed}>
          <div className="rail-header">
            <div className="rail-tabs" role="tablist" aria-label="Results and layers">
              <button type="button" role="tab" aria-selected={rightTab === 'results'} onClick={() => setRightTab('results')}>Results</button>
              <button type="button" role="tab" aria-selected={rightTab === 'layers'} onClick={() => setRightTab('layers')}>Layers</button>
            </div>
            <button type="button" className="gc-icon-btn" onClick={() => setRightRailCollapsed(true)} aria-label="Fold this panel" title="Fold this panel"><PanelRightClose /></button>
          </div>
          <div className="rail-scroll" role="tabpanel">
            {rightTab === 'results' ? (
              <ResultsPanel
                hasArea={hasArea}
                areaHa={aoiAreaHa}
                period={made.period}
                sensorLabel={made.sensorLabel}
                stages={stages}
                statistics={statistics}
                totalAreaHa={totalAreaHa}
                confidence={confidence}
                meta={resultMeta}
                stale={stale}
                confidenceVisible={confidenceVisible}
                confidenceReady={!!tileUrls.confidence}
                onToggleConfidence={() => { setConfidenceVisible(!confidenceVisible); if (isPhone()) showPanel('map'); }}
                correctMode={activeTool === 'correct'}
                correctionCount={corrections.length}
                onCorrect={() => pickTool('correct')}
                onAnalyse={() => void analyse()}
                onCompare={openCompare}
                onMonitor={() => setMonitorOpen(true)}
                onStudyMap={() => setIsStudyAreaModalOpen(true)}
                onReport={() => setReportOpen(true)}
                onPdf={triggerPdfBriefing}
                generatingPdf={generatingPdf}
                downloading={downloading}
                onDownload={(f) => void triggerDownload(f)}
                extras={extras}
              />
            ) : (
              <LayersPanel
                hasArea={hasArea}
                layers={layerStack}
                activeLayer={activeLayer}
                onSelect={selectLayer}
                loaderFor={layerLoader}
                opacity={opacity}
                onOpacity={setOpacity}
                buildingCount={buildingStats?.building_count ?? null}
                showBuildings={showBuildingLayer}
                onToggleBuildings={() => setShowBuildingLayer(!showBuildingLayer)}
              />
            )}
          </div>
        </aside>

        <div className={`rail-backdrop ${mobilePanel !== 'map' ? 'active' : ''}`} onClick={() => showPanel('map')} aria-hidden="true" />
      </div>

      <MobileBottomNav active={mobilePanel} onSelect={(p) => showPanel(p === mobilePanel ? 'map' : p)} />

      {/* ---------- Dialogs ---------- */}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} onPlace={selectLocation} />

      <CompareView
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        areas={compareAreas}
        start={startDate}
        end={endDate}
        settings={classifierSettings}
        current={statistics && tileUrls.classified && !stale && !corrections.length
          ? { statistics, totalAreaHa: totalAreaHa ?? 0, tileUrl: tileUrls.classified, meta: resultMeta ?? {} }
          : null}
      />

      <MonitorPanel
        open={monitorOpen}
        onClose={() => setMonitorOpen(false)}
        store={monitorStore}
        coords={coords}
        suggestedName={areaName}
        onShowArea={(m) => { setMonitorOpen(false); handleAOIDrawn(m.coords); }}
      />

      <Dialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Full report"
        size="full"
        actions={<button type="button" className="gc-btn gc-btn-sm" onClick={() => window.print()}>Print</button>}
      >
        <ReportView
          areaName={areaName}
          coords={coords}
          period={made.period}
          sensorLabel={made.sensorLabel}
          cloudCover={made.settings.cloud_cover}
          modelLabel={made.modelLabel}
          numTrees={made.settings.model_type === 'dynamic_world' ? null : made.settings.num_trees}
          radar={made.settings.use_sar_fusion}
          processingTime={processingTime}
          imageQuality={imageQuality}
          meta={resultMeta}
          statistics={statistics}
          totalAreaHa={totalAreaHa}
          extras={extras.filter((x) => x.id !== 'change')}
          waterDynamicsData={waterDynamicsData}
          terrainData={terrainData}
          spectralData={spectralData}
          climateData={climateData}
          loadingClimate={loadingClimate}
          onClimate={fetchClimateContext}
          climateOverlay={activeClimateOverlay}
          onClimateOverlay={handleToggleClimateOverlay}
          onSelectLayer={(l) => { setActiveLayer(l as typeof activeLayer); setReportOpen(false); }}
        />
      </Dialog>

      <Dialog open={saveModalOpen} onClose={() => setSaveModalOpen(false)} title="Save this analysis" size="sm">
        <form className="gc-dialog-scroll" onSubmit={(e) => { e.preventDefault(); handleSaveWorkspace(); }}>
          <label className="field"><span>Name</span>
            <input className="gc-field w-full" value={newWorkspaceName} onChange={(e) => setNewWorkspaceName(e.target.value)} placeholder={areaName} autoFocus />
          </label>
          <p className="panel-text">Keeps the area, dates, layers and results in this browser. Use Share for a link that works elsewhere.</p>
          <button type="submit" className="gc-btn gc-btn-primary mt-4 w-full">Save</button>
        </form>
      </Dialog>

      <Dialog open={isWorkspaceLibraryOpen} onClose={() => setIsWorkspaceLibraryOpen(false)} title="Saved analyses" size="md">
        <div className="gc-dialog-scroll">
          {savedWorkspaces.length === 0 && <p className="panel-text !mt-0">Nothing saved yet. Draw an area, then press Save in the top bar.</p>}
          <ul className="saved-list">
            {savedWorkspaces.map((ws) => (
              <li key={ws.id}>
                <div className="min-w-0 flex-1">
                  <b>{ws.name}</b>
                  <span>{[ws.layer_state?.statistics ? 'Classified' : 'Not analysed yet', ws.updated_at && new Date(ws.updated_at).toLocaleDateString()].filter(Boolean).join(', ')}</span>
                </div>
                <button type="button" className="gc-btn gc-btn-sm" onClick={() => handleRestoreWorkspace(ws)}>Open</button>
                <button type="button" className="gc-icon-btn" onClick={() => handleDeleteWorkspace(ws.id)} aria-label={`Delete ${ws.name}`} title="Delete"><Trash2 /></button>
              </li>
            ))}
          </ul>
        </div>
      </Dialog>

      <STACBrowserModal
        isOpen={isSTACModalOpen}
        onClose={() => setIsSTACModalOpen(false)}
        aoiCoords={coords}
        startDate={startDate}
        endDate={endDate}
        apiBase={API_BASE}
        onApplySceneSettings={(newStart, newEnd, newSensor) => {
          setStartDate(newStart);
          setEndDate(newEnd);
          setSelectedSensor(newSensor as typeof selectedSensor);
        }}
      />

      <StudyAreaMapModal
        isOpen={isStudyAreaModalOpen}
        onClose={() => setIsStudyAreaModalOpen(false)}
        aoiCoords={coords}
        aoiAreaHa={aoiAreaHa}
        mapCenter={mapCenter}
        startDate={made.start}
        endDate={made.end}
        sensorLabel={made.sensorLabel}
        statistics={statistics || undefined}
        classifiedUrl={tileUrls.classified}
      />

      <CustomTrainingModal
        isOpen={showCustomTrainingModal}
        onClose={() => setShowCustomTrainingModal(false)}
        activeData={customTrainingData}
        onApplyTrainingData={(data) => {
          setCustomTrainingData(data);
          setSuccessMessage(data ? 'Your field samples will be used in the next analysis.' : 'Field samples removed. The next analysis uses automatic samples.');
        }}
      />

      <ProjectShareModal
        isOpen={showProjectShareModal}
        onClose={() => setShowProjectShareModal(false)}
        aoiCoords={coords}
        layerState={snapshot}
        onLoadProject={handleLoadProject}
      />

      {tourOn && <Tour hasResults={!!statistics && !stages} failed={analysisFailed} onEnd={endTour} onPanel={(p: TourPanel) => { if (p !== 'map' || isPhone()) showPanel(p); }} />}
    </div>
  );
}
