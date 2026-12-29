'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Printer } from 'lucide-react';

interface StudyAreaMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  aoiCoords: number[][];
  aoiAreaHa: number | null;
  mapCenter: [number, number];
  startDate: string;
  endDate: string;
  sensorLabel: string;
  statistics?: Record<string, { area_ha: number; percentage: number; pixel_count: number }>;
  classifiedUrl?: string;
}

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

const BASEMAP_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const EARTH_CIRCUMFERENCE_M = 40075016.686;

const INK = '#16201B';
const MUTED = '#565E58';
const LINE = '#D9DDD8';
const ACCENT = '#1E5A43';

// Sheet layout in drawing units. The map frame carries nothing but the map: coordinates sit in
// its margins, and the north arrow, legend and scale have a column of their own.
const SHEET = { w: 1400, h: 960 };
const FRAME = { x: 110, y: 140, w: 920, h: 710 };
const SIDE = { x: 1070, w: 280 };
const RENDER_SCALE = 2;

interface SheetOptions {
  title: string;
  author: string;
  graticule: boolean;
  legend: boolean;
  northArrow: boolean;
  scaleBar: boolean;
}

// Web Mercator, normalised to 0..1 across the world
const toX = (lng: number) => (lng + 180) / 360;
const toY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};
const fromX = (x: number) => x * 360 - 180;
const fromY = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** Largest 1, 2 or 5 × 10ⁿ that is not above `max`. */
const niceStep = (max: number) => {
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  return ([5, 2, 1].find((m) => m * p <= max) ?? 1) * p;
};

const formatDegrees = (value: number, step: number, positive: string, negative: string) => {
  const digits = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  return `${Math.abs(value).toFixed(digits)}° ${value >= 0 ? positive : negative}`;
};

const loadTile = (url: string, tries = 5): Promise<HTMLImageElement | null> =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    // Earth Engine refuses tiles when too many are asked for at once, so ask again
    img.onerror = () => {
      if (!tries || !url.includes('earthengine')) resolve(null);
      else setTimeout(() => void loadTile(url, tries - 1).then(resolve), 700 * 1.8 ** (5 - tries) * (0.6 + Math.random() * 0.8));
    };
    img.src = url;
  });

/** Work out which ground area the frame shows, and at what scale. */
function getView(coords: number[][], center: [number, number]) {
  const lngs = coords.length ? coords.map((c) => c[0]) : [center[1] - 0.05, center[1] + 0.05];
  const lats = coords.length ? coords.map((c) => c[1]) : [center[0] - 0.05, center[0] + 0.05];
  const x0 = toX(Math.min(...lngs));
  const x1 = toX(Math.max(...lngs));
  const y0 = toY(Math.max(...lats));
  const y1 = toY(Math.min(...lats));
  // Drawing units per world width, leaving a margin around the study area
  const k = Math.min((FRAME.w * 0.8) / Math.max(x1 - x0, 1e-7), (FRAME.h * 0.8) / Math.max(y1 - y0, 1e-7));
  const left = (x0 + x1) / 2 - FRAME.w / 2 / k;
  const top = (y0 + y1) / 2 - FRAME.h / 2 / k;
  return {
    k,
    left,
    top,
    centerLat: fromY((y0 + y1) / 2),
    centerLng: fromX((x0 + x1) / 2),
    px: (lng: number) => FRAME.x + (toX(lng) - left) * k,
    py: (lat: number) => FRAME.y + (toY(lat) - top) * k,
  };
}

type View = ReturnType<typeof getView>;

async function loadLayer(template: string, view: View, maxZoom: number) {
  const z = Math.max(0, Math.min(maxZoom, Math.ceil(Math.log2(view.k / 256))));
  const n = Math.pow(2, z);
  const jobs: Promise<{ img: HTMLImageElement | null; x: number; y: number; size: number }>[] = [];
  const size = view.k / n;
  for (let ty = Math.max(0, Math.floor(view.top * n)); ty <= Math.min(n - 1, Math.floor((view.top + FRAME.h / view.k) * n)); ty++) {
    for (let tx = Math.floor(view.left * n); tx <= Math.floor((view.left + FRAME.w / view.k) * n); tx++) {
      const wrapped = ((tx % n) + n) % n;
      const url = template.replace('{z}', String(z)).replace('{x}', String(wrapped)).replace('{y}', String(ty));
      jobs.push(
        loadTile(url).then((img) => ({
          img,
          x: FRAME.x + (tx / n - view.left) * view.k,
          y: FRAME.y + (ty / n - view.top) * view.k,
          size,
        }))
      );
    }
  }
  return Promise.all(jobs);
}

type Layer = Awaited<ReturnType<typeof loadLayer>>;

export function StudyAreaMapModal({
  isOpen,
  onClose,
  aoiCoords,
  aoiAreaHa,
  mapCenter,
  startDate,
  endDate,
  sensorLabel,
  statistics,
  classifiedUrl,
}: StudyAreaMapModalProps) {
  const [options, setOptions] = useState<SheetOptions>({
    title: 'Regional land cover analysis',
    author: 'GeoClass',
    graticule: true,
    legend: true,
    northArrow: true,
    scaleBar: true,
  });
  const [layers, setLayers] = useState<{ base: Layer; classified: Layer } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const classifiedLoaded = !!layers?.classified.some((t) => t.img);

  // Fetch the imagery once per opening; the sheet itself redraws on every option change
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const view = getView(aoiCoords, mapCenter);
    Promise.all([
      loadLayer(BASEMAP_URL, view, 17),
      classifiedUrl ? loadLayer(classifiedUrl, view, 14) : Promise.resolve([] as Layer),
    ]).then(([base, classified]) => {
      if (!cancelled) setLayers({ base, classified });
    });
    return () => {
      cancelled = true;
      setLayers(null);
      setExportError(null);
    };
  }, [isOpen, aoiCoords, mapCenter, classifiedUrl]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!isOpen || !ctx) return;
    const view = getView(aoiCoords, mapCenter);
    // Canvas text can't read CSS variables, so resolve the page's own font first
    const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
    const font = (size: number, weight = 400) => `${weight} ${size}px ${family}`;
    const text = (value: string, x: number, y: number, size: number, color = INK, weight = 400, align: CanvasTextAlign = 'left', maxWidth?: number) => {
      let s = size;
      ctx.font = font(s, weight);
      while (maxWidth && s > 11 && ctx.measureText(value).width > maxWidth) ctx.font = font(--s, weight);
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(value, x, y, maxWidth);
    };

    ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, SHEET.w, SHEET.h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(20, 20, SHEET.w - 40, SHEET.h - 40);

    // Heading
    text(options.title, 50, 72, 30, INK, 650, 'left', 900);
    text(options.author, 50, 102, 17, MUTED, 400, 'left', 900);
    text(sensorLabel, SHEET.w - 50, 72, 17, INK, 500, 'right', 360);
    text(`${startDate} to ${endDate}`, SHEET.w - 50, 100, 16, MUTED, 400, 'right', 360);

    // Map
    ctx.save();
    ctx.beginPath();
    ctx.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    ctx.clip();
    ctx.fillStyle = '#E9ECE8';
    ctx.fillRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    // Half a unit of bleed hides seams between tiles
    layers?.base.forEach((t) => t.img && ctx.drawImage(t.img, t.x, t.y, t.size + 0.5, t.size + 0.5));
    ctx.globalAlpha = 0.85;
    layers?.classified.forEach((t) => t.img && ctx.drawImage(t.img, t.x, t.y, t.size, t.size));
    ctx.globalAlpha = 1;

    const west = fromX(view.left);
    const east = fromX(view.left + FRAME.w / view.k);
    const north = fromY(view.top);
    const south = fromY(view.top + FRAME.h / view.k);
    const step = niceStep((east - west) / 3);
    const lngTicks: number[] = [];
    const latTicks: number[] = [];
    if (options.graticule) {
      for (let i = Math.ceil(west / step); i * step <= east; i++) lngTicks.push(i * step);
      for (let i = Math.ceil(south / step); i * step <= north; i++) latTicks.push(i * step);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      lngTicks.forEach((l) => { ctx.moveTo(view.px(l), FRAME.y); ctx.lineTo(view.px(l), FRAME.y + FRAME.h); });
      latTicks.forEach((l) => { ctx.moveTo(FRAME.x, view.py(l)); ctx.lineTo(FRAME.x + FRAME.w, view.py(l)); });
      ctx.stroke();
    }

    if (aoiCoords.length > 2) {
      ctx.beginPath();
      aoiCoords.forEach(([lng, lat], i) => (i ? ctx.lineTo(view.px(lng), view.py(lat)) : ctx.moveTo(view.px(lng), view.py(lat))));
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    ctx.beginPath();
    lngTicks.forEach((l) => { ctx.moveTo(view.px(l), FRAME.y + FRAME.h); ctx.lineTo(view.px(l), FRAME.y + FRAME.h + 7); });
    latTicks.forEach((l) => { ctx.moveTo(FRAME.x - 7, view.py(l)); ctx.lineTo(FRAME.x, view.py(l)); });
    ctx.stroke();
    lngTicks.forEach((l) => text(formatDegrees(l, step, 'E', 'W'), view.px(l), FRAME.y + FRAME.h + 26, 14, MUTED, 400, 'center'));
    latTicks.forEach((l) => text(formatDegrees(l, step, 'N', 'S'), FRAME.x - 12, view.py(l) + 5, 14, MUTED, 400, 'right', 76));

    // Side column, top to bottom
    let y = FRAME.y;
    if (options.northArrow) {
      const cx = SIDE.x + 22;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx + 15, y + 46);
      ctx.lineTo(cx, y + 36);
      ctx.lineTo(cx - 15, y + 46);
      ctx.closePath();
      ctx.fill();
      text('N', cx, y + 70, 20, INK, 650, 'center');
      y += 106;
    }

    text('Study area', SIDE.x, y + 14, 15, MUTED);
    text(aoiAreaHa ? `${Math.round(aoiAreaHa).toLocaleString()} ha` : 'No area drawn', SIDE.x, y + 42, 24, INK, 600);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 3;
    ctx.strokeRect(SIDE.x + 1.5, y + 61, 22, 14);
    text('Boundary', SIDE.x + 36, y + 74, 16);
    y += 116;

    if (options.legend && statistics) {
      text('Land cover', SIDE.x, y + 14, 15, MUTED);
      y += 30;
      Object.entries(statistics).forEach(([name, data]) => {
        ctx.fillStyle = LULC_COLORS[name] || '#8CA0AA';
        ctx.fillRect(SIDE.x, y, 18, 18);
        text(name, SIDE.x + 30, y + 15, 16, INK, 400, 'left', 160);
        text(`${data.percentage.toFixed(1)}%`, SIDE.x + SIDE.w, y + 15, 16, MUTED, 400, 'right');
        y += 30;
      });
      if (!classifiedLoaded) text('Classes not drawn on this map', SIDE.x, y + 14, 13, MUTED, 400, 'left', SIDE.w);
    }

    if (options.scaleBar) {
      const metresPerUnit = (EARTH_CIRCUMFERENCE_M * Math.cos((view.centerLat * Math.PI) / 180)) / view.k;
      const metres = niceStep(SIDE.w * 0.8 * metresPerUnit);
      const width = metres / metresPerUnit;
      const by = FRAME.y + FRAME.h - 14;
      const km = metres >= 1000;
      const label = (m: number) => (km ? `${m / 1000}` : `${m}`);
      ctx.fillStyle = INK;
      ctx.fillRect(SIDE.x, by, width / 2, 10);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(SIDE.x, by, width, 10);
      text('0', SIDE.x, by - 9, 14);
      text(label(metres / 2), SIDE.x + width / 2, by - 9, 14, INK, 400, 'center');
      text(`${label(metres)} ${km ? 'km' : 'm'}`, SIDE.x + width, by - 9, 14, INK, 400, 'center');
    }

    // Footer
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(50, 895);
    ctx.lineTo(SHEET.w - 50, 895);
    ctx.stroke();
    text(
      `Centre ${formatDegrees(view.centerLat, 0.0001, 'N', 'S')}, ${formatDegrees(view.centerLng, 0.0001, 'E', 'W')} · Web Mercator, WGS 84 coordinates`,
      50, 920, 14, MUTED, 400, 'left', 700
    );
    text(`Imagery © Esri · Made with GeoClass, ${new Date().toLocaleDateString()}`, SHEET.w - 50, 920, 14, MUTED, 400, 'right', 540);
  }, [isOpen, options, layers, classifiedLoaded, aoiCoords, aoiAreaHa, mapCenter, startDate, endDate, sensorLabel, statistics]);

  if (!isOpen) return null;

  const withSheet = (use: (url: string) => void) => {
    setExportError(null);
    canvasRef.current?.toBlob((blob) => {
      if (!blob) {
        setExportError("The map couldn't be exported. Close this window and try again.");
        return;
      }
      const url = URL.createObjectURL(blob);
      use(url);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }, 'image/png');
  };

  const handleExportPNG = () =>
    withSheet((url) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = `geoclass-study-area-${startDate}.png`;
      a.click();
    });

  // Print the sheet alone, not the workspace behind it
  const handlePrint = () =>
    withSheet((url) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
      document.body.appendChild(frame);
      const doc = frame.contentDocument!;
      doc.head.innerHTML = '<style>@page{size:landscape;margin:10mm}body{margin:0}img{width:100%;max-height:100vh;object-fit:contain}</style>';
      const img = doc.createElement('img');
      img.onload = () => {
        frame.contentWindow?.print();
        setTimeout(() => frame.remove(), 60000);
      };
      img.src = url;
      doc.body.appendChild(img);
    });

  const toggles: [keyof SheetOptions, string][] = [
    ['northArrow', 'North arrow'],
    ['scaleBar', 'Scale bar'],
    ['graticule', 'Coordinate grid'],
    ['legend', 'Legend'],
  ];

  return (
    <div className="fixed inset-0 z-[9999] bg-black/60 flex items-center justify-center p-3 sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="study-map-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-[#FFFFFF] border border-[#D9DDD8] rounded-md w-full max-w-5xl max-h-[92dvh] flex flex-col overflow-hidden"
      >
        <div className="p-3 sm:p-4 border-b border-[#D9DDD8] flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h3 id="study-map-title" className="text-sm font-semibold text-[#16201B]">Study area map</h3>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button type="button" onClick={handlePrint} disabled={!layers} className="gc-btn" aria-label="Print map">
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print</span>
            </button>
            <button type="button" onClick={handleExportPNG} disabled={!layers} className="gc-btn gc-btn-primary">
              <Download className="w-3.5 h-3.5" />
              <span>Export PNG</span>
            </button>
            <button type="button" onClick={onClose} className="gc-icon-btn" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {([['title', 'Map title'], ['author', 'Author or organisation']] as const).map(([key, label]) => (
              <label key={key} className="block text-[11.5px] font-medium text-[#565E58]">
                {label}
                <input
                  type="text"
                  value={options[key]}
                  onChange={(e) => setOptions((o) => ({ ...o, [key]: e.target.value }))}
                  className="mt-1 block w-full bg-white border border-[#D9DDD8] rounded px-2.5 py-2 text-[13px] text-[#16201B] focus:border-[#1E5A43] focus:outline-none"
                />
              </label>
            ))}
            <div className="sm:col-span-2 flex flex-wrap gap-x-5 gap-y-2.5">
              {toggles.map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer select-none text-[12.5px] text-[#16201B]">
                  <input
                    type="checkbox"
                    checked={options[key] as boolean}
                    onChange={(e) => setOptions((o) => ({ ...o, [key]: e.target.checked }))}
                    className="accent-[#1E5A43]"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          {exportError && <p role="alert" className="text-[12.5px] text-[#A84E42]">{exportError}</p>}

          {/* Scrolls sideways on phones so the sheet's text stays readable */}
          <div className="relative overflow-x-auto border border-[#D9DDD8] rounded">
            <canvas
              ref={canvasRef}
              width={SHEET.w * RENDER_SCALE}
              height={SHEET.h * RENDER_SCALE}
              className="block w-full min-w-[640px] h-auto"
              role="img"
              aria-label={`Map of the study area, titled ${options.title}`}
            />
            {!layers && (
              <p className="absolute top-1/2 left-1/3 -translate-x-1/2 bg-[#FFFFFF] border border-[#D9DDD8] rounded px-2 py-1 text-[11.5px] text-[#565E58]">
                Loading imagery…
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
