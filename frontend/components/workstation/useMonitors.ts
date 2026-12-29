'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

const KEY = 'geoclass_monitor_key';

export interface MonitorChange { class: string; before_ha: number; now_ha: number; change_ha: number; change_pct: number | null; limit_pct: number; crossed: boolean }
export interface MonitorRun {
  id: string;
  ran_at: string;
  status: 'ok' | 'cloudy' | 'failed';
  alert: boolean;
  seen: boolean;
  seen_pct?: number | null;
  windows?: { now: string[]; before: string[] };
  changes?: MonitorChange[];
}
export interface AreaMonitor {
  id: string;
  name: string;
  coords: number[][];
  area_ha: number;
  cadence: 'weekly' | 'monthly';
  limits: Record<string, number>;
  email?: string | null;
  email_confirmed?: boolean;
  next_run_at: string;
  runs: MonitorRun[];
}

/** There are no accounts, so a random key kept in this browser is what ties monitored areas to their owner. */
function browserKey(create: boolean): string | null {
  try {
    const found = localStorage.getItem(KEY);
    if (found || !create) return found;
    const key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, key);
    return key;
  } catch {
    return null;
  }
}

async function call<T>(path: string, method: string, body?: unknown): Promise<T> {
  const key = browserKey(true);
  if (!key) throw new Error('This browser is blocking storage, which monitoring needs to remember your areas.');
  return api<T>(path, { method, body, headers: { 'X-GeoClass-Key': key } });
}

export const hasUnseenAlert = (m: AreaMonitor) => m.runs.some((r) => r.alert && !r.seen);

export function useMonitors(open: boolean) {
  const [monitors, setMonitors] = useState<AreaMonitor[] | null>(null);
  const [emailAvailable, setEmailAvailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await call<{ monitors: AreaMonitor[]; email_available: boolean }>('/api/monitors', 'GET');
      setMonitors(r.monitors);
      setEmailAvailable(r.email_available);
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  // On start only people who already watch an area are asked about; everyone else when the panel opens
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request, not during the effect
    if (open || browserKey(false)) void refresh();
  }, [open, refresh]);

  const replace = (m: AreaMonitor) => setMonitors((all) => (all ?? []).map((x) => (x.id === m.id ? m : x)));

  return {
    monitors,
    emailAvailable,
    loadError,
    refresh,
    create: async (body: { name: string; coords: number[][]; cadence: string; limits: Record<string, number>; email?: string }) => {
      const m = await call<AreaMonitor>('/api/monitors', 'POST', body);
      setMonitors((all) => [m, ...(all ?? [])]);
      return m;
    },
    run: async (id: string) => replace(await call<AreaMonitor>(`/api/monitors/${id}/run`, 'POST')),
    markSeen: async (id: string) => {
      await call(`/api/monitors/${id}/seen`, 'POST');
      setMonitors((all) => (all ?? []).map((m) => (m.id === id ? { ...m, runs: m.runs.map((r) => ({ ...r, seen: true })) } : m)));
    },
    remove: async (id: string) => {
      await call(`/api/monitors/${id}`, 'DELETE');
      setMonitors((all) => (all ?? []).filter((m) => m.id !== id));
    },
  };
}
export type MonitorStore = ReturnType<typeof useMonitors>;
