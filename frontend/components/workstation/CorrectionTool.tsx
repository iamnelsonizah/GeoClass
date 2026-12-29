'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { Correction, LULC_CLASS_NAMES, LULC_COLORS } from './types';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Which class the map shows at a point, read from the colour of the classified tile under it. */
async function classAt(map: L.Map, latlng: L.LatLng, tileUrl: string): Promise<number | null> {
  const zoom = Math.min(18, Math.max(14, Math.ceil(map.getZoom())));
  const pt = map.project(latlng, zoom);
  const [x, y] = [Math.floor(pt.x / 256), Math.floor(pt.y / 256)];
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = tileUrl.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y));
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, -Math.floor(pt.x - x * 256), -Math.floor(pt.y - y * 256));
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  if (a < 128) return null;
  const distances = LULC_CLASS_NAMES.map((n) => { const c = rgb(LULC_COLORS[n]); return Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b); });
  const best = distances.indexOf(Math.min(...distances));
  return distances[best] < 24 ? best : null;
}

function inside(lng: number, lat: number, ring: number[][]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Click a spot, choose what it really is. Existing corrections stay on the map as coloured dots. */
export default function CorrectionTool({ enabled, corrections, area, classifiedUrl, onAdd }: {
  enabled: boolean;
  corrections: Correction[];
  area: number[][];
  classifiedUrl?: string;
  onAdd: (c: Correction) => void;
}) {
  const map = useMap();
  const [spot, setSpot] = useState<{ latlng: L.LatLng; node: HTMLElement; popup: L.Popup; outside: boolean; now: number | null | 'reading' } | null>(null);
  const areaRef = useRef(area);
  const urlRef = useRef(classifiedUrl);
  useEffect(() => { areaRef.current = area; urlRef.current = classifiedUrl; });

  useEffect(() => {
    if (!enabled) return;
    const container = map.getContainer();
    container.classList.add('is-correcting');
    let current: L.Popup | null = null;

    const onClick = (e: L.LeafletMouseEvent) => {
      const node = document.createElement('div');
      // The new popup is remembered first: opening it closes the previous one, whose handler checks this
      const popup = L.popup({ className: 'correct-popup', minWidth: 232, maxWidth: 232, autoPanPadding: [16, 72] });
      current = popup;
      popup.on('remove', () => { if (current === popup) { current = null; setSpot(null); } });
      const outside = !inside(e.latlng.lng, e.latlng.lat, areaRef.current);
      const url = urlRef.current;
      setSpot({ latlng: e.latlng, node, popup, outside, now: url && !outside ? 'reading' : null });
      popup.setLatLng(e.latlng).setContent(node).openOn(map);
      if (url && !outside) {
        classAt(map, e.latlng, url).catch(() => null).then((now) => setSpot((s) => (s?.node === node ? { ...s, now } : s)));
      }
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
      container.classList.remove('is-correcting');
      current?.remove();
      setSpot(null);
    };
  }, [map, enabled]);

  // Content arrives through a portal, so Leaflet has to be told to measure it
  useEffect(() => { spot?.popup.update(); }, [spot]);

  useEffect(() => {
    const dots = corrections.map((c) =>
      L.circleMarker([c.lat, c.lng], { radius: 6, color: '#16201B', weight: 2, fillColor: LULC_COLORS[LULC_CLASS_NAMES[c.class_id]], fillOpacity: 1, interactive: false }).addTo(map),
    );
    return () => dots.forEach((d) => d.remove());
  }, [map, corrections]);

  if (!spot) return null;
  return createPortal(
    spot.outside ? <p className="correct-now">This spot is outside your area.</p> : (
      <>
        <p className="correct-now">
          {spot.now === 'reading' ? 'Reading the map…' : spot.now === null ? 'What is really here?' : <>Mapped as <b>{LULC_CLASS_NAMES[spot.now]}</b>. What is really here?</>}
        </p>
        <div className="correct-classes">
          {LULC_CLASS_NAMES.map((name, id) => (
            <button
              key={name}
              type="button"
              disabled={spot.now === id}
              onClick={() => {
                onAdd({ lng: spot.latlng.lng, lat: spot.latlng.lat, class_id: id });
                spot.popup.remove();
              }}
            >
              <i style={{ background: LULC_COLORS[name] }} />{name}
            </button>
          ))}
        </div>
      </>
    ),
    spot.node,
  );
}
