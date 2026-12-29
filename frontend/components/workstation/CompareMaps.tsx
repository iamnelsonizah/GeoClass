'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import '@/lib/tileRetry';

const IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export interface CompareSide {
  title: string;
  coords: number[][];
  tileUrl?: string;
  busy: boolean;
}

/** Two maps side by side. When both show the same area, moving one moves the other. */
export default function CompareMaps({ left, right, linked, showCover }: { left: CompareSide; right: CompareSide; linked: boolean; showCover: boolean }) {
  const holders = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const maps = useRef<L.Map[]>([]);
  const cover = useRef<(L.TileLayer | null)[]>([null, null]);
  const linkedRef = useRef(linked);
  const sides = [left, right];

  useEffect(() => { linkedRef.current = linked; }, [linked]);

  useEffect(() => {
    const created = holders.map((h) => {
      const map = L.map(h.current!, { zoomControl: false, zoomSnap: 0.5, attributionControl: true });
      map.attributionControl.setPrefix(false);
      map.setView([0, 0], 2);
      L.tileLayer(IMAGERY, { maxZoom: 19, attribution: 'Imagery © Esri' }).addTo(map);
      return map;
    });
    maps.current = created;
    let moving = false;
    created.forEach((map, i) => {
      map.on('move', () => {
        if (moving || !linkedRef.current) return;
        moving = true;
        created[1 - i].setView(map.getCenter(), map.getZoom(), { animate: false });
        moving = false;
      });
    });
    return () => { created.forEach((m) => m.remove()); maps.current = []; cover.current = [null, null]; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Outline and framing
  const keys = [JSON.stringify(left.coords), JSON.stringify(right.coords)];
  useEffect(() => {
    const outlines = maps.current.map((map, i) => {
      const pts = (JSON.parse(keys[i]) as number[][]).map((c) => [c[1], c[0]] as [number, number]);
      if (pts.length < 3) return null;
      const line = L.polygon(pts, { color: '#FFD400', weight: 2, fill: false, interactive: false }).addTo(map);
      const fit = () => { map.invalidateSize({ animate: false }); map.fitBounds(line.getBounds(), { padding: [24, 24], animate: false }); };
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(map.getContainer());
      return { line, ro };
    });
    return () => outlines.forEach((o) => { o?.ro.disconnect(); o?.line.remove(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys[0], keys[1]]);

  useEffect(() => {
    [left.tileUrl, right.tileUrl].forEach((url, i) => {
      cover.current[i]?.remove();
      cover.current[i] = url && showCover && maps.current[i] ? L.tileLayer(url, { opacity: 0.85, maxZoom: 19 }).addTo(maps.current[i]) : null;
    });
  }, [left.tileUrl, right.tileUrl, showCover]);

  return (
    <div className="compare-maps">
      {sides.map((s, i) => (
        <figure key={i}>
          <figcaption>{s.title}</figcaption>
          <div ref={holders[i]} className="compare-map" />
          {s.busy && <p className="compare-busy" role="status">Classifying…</p>}
        </figure>
      ))}
    </div>
  );
}
