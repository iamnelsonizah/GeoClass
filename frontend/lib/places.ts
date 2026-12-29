import type { LocationSuggestion } from '@/components/workstation/types';
import { parseCoordinateQuery } from '@/components/workstation/utils';

interface NominatimPlace {
  place_id?: number;
  lat: string;
  lon: string;
  display_name?: string;
  type?: string;
  address?: Record<string, string>;
}

/** Coordinates typed straight into a search box, e.g. "7.8, 6.74" */
export function coordinateSuggestion(query: string): LocationSuggestion | null {
  const c = parseCoordinateQuery(query);
  if (!c) return null;
  const short = `${c.lat.toFixed(4)}°, ${c.lng.toFixed(4)}°`;
  return { id: `coord-${c.lat}-${c.lng}`, label: `Coordinates ${short}`, shortLabel: short, lat: c.lat, lng: c.lng, type: 'coordinate' };
}

/** Place search through OpenStreetMap's Nominatim. */
export async function searchPlaces(query: string, signal?: AbortSignal, limit = 5): Promise<LocationSuggestion[]> {
  const params = new URLSearchParams({ q: query, format: 'jsonv2', addressdetails: '1', limit: String(limit) });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Place search is not answering. Try again in a moment.');
  const results: NominatimPlace[] = await res.json();
  return results.flatMap((item) => {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const label = item.display_name || query;
    return [{ id: String(item.place_id ?? `${lat}-${lng}`), label, shortLabel: label.split(',')[0], lat, lng, type: item.type }];
  });
}
