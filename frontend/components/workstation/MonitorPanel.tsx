'use client';

import React, { useState } from 'react';
import Dialog from './Dialog';
import { humanizeError } from '@/lib/geo';
import { hasUnseenAlert, type AreaMonitor, type MonitorRun, type MonitorStore } from './useMonitors';

const WATCHED = ['Forest', 'Water', 'Urban'] as const;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const ha = (v: number) => Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 1 });
const sign = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '');

export default function MonitorPanel({
  open, onClose, store, coords, suggestedName, onShowArea,
}: {
  open: boolean;
  onClose: () => void;
  store: MonitorStore;
  coords: number[][];
  suggestedName: string;
  onShowArea: (m: AreaMonitor) => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Watch for change" size="lg">
      <div className="gc-dialog-scroll">
        <p className="panel-text !mt-0">
          GeoClass measures the last 90 days against the same 90 days a year earlier, on the schedule you choose, and flags any class that moves past your limit.
        </p>
        {coords.length > 2
          ? <CreateForm key={suggestedName} store={store} coords={coords} suggestedName={suggestedName} />
          : <p className="panel-note mt-4">Draw an area on the map first, then come back here to watch it.</p>}

        <h3 className="panel-subtitle mt-6">Your watched areas</h3>
        {store.loadError && <p className="form-error" role="alert">{humanizeError(store.loadError)} <button type="button" onClick={store.refresh}>Try again</button></p>}
        {!store.loadError && store.monitors === null && <p className="panel-text">Loading…</p>}
        {store.monitors?.length === 0 && <p className="panel-text">None yet.</p>}
        <ul className="monitor-list">
          {store.monitors?.map((m) => <MonitorItem key={m.id} m={m} store={store} onShow={() => onShowArea(m)} />)}
        </ul>
        <p className="panel-text">This list belongs to this browser. Clearing its site data removes your access to it.</p>
      </div>
    </Dialog>
  );
}

function CreateForm({ store, coords, suggestedName }: { store: MonitorStore; coords: number[][]; suggestedName: string }) {
  const [name, setName] = useState(suggestedName);
  const [cadence, setCadence] = useState('monthly');
  const [limits, setLimits] = useState<Record<string, { on: boolean; pct: string }>>({
    Forest: { on: true, pct: '10' }, Water: { on: true, pct: '10' }, Urban: { on: true, pct: '10' },
  });
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = Object.fromEntries(WATCHED.filter((c) => limits[c].on).map((c) => [c, Number(limits[c].pct)]));
    if (!Object.keys(chosen).length) { setError('Pick at least one class to watch.'); return; }
    if (Object.values(chosen).some((v) => !(v >= 1 && v <= 100))) { setError('Limits must be between 1 and 100%.'); return; }
    setBusy(true);
    setError(null);
    try {
      const m = await store.create({ name: name.trim() || 'Watched area', coords, cadence, limits: chosen, email: email.trim() || undefined });
      setEmail('');
      // The first check gives a starting point straight away. If it fails, the schedule picks it up.
      await store.run(m.id).catch(() => store.refresh());
    } catch (err) {
      setError(humanizeError((err as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="monitor-form" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
        <label><span>Name</span><input className="gc-field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <label><span>Check</span>
          <select className="gc-field" value={cadence} onChange={(e) => setCadence(e.target.value)}>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
          </select>
        </label>
      </div>
      <fieldset>
        <legend>Alert me when cover changes by more than</legend>
        <div className="monitor-limits">
          {WATCHED.map((c) => (
            <div key={c}>
              <label><input type="checkbox" checked={limits[c].on} onChange={(e) => setLimits({ ...limits, [c]: { ...limits[c], on: e.target.checked } })} />{c}</label>
              <span><input className="gc-field" type="number" min={1} max={100} value={limits[c].pct} disabled={!limits[c].on} aria-label={`${c} limit in percent`} onChange={(e) => setLimits({ ...limits, [c]: { ...limits[c], pct: e.target.value } })} />%</span>
            </div>
          ))}
        </div>
      </fieldset>
      {store.emailAvailable && (
        <label><span>Email alerts (optional)</span><input className="gc-field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="You will be asked to confirm it" /></label>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="gc-btn gc-btn-primary" disabled={busy}>{busy ? 'Running the first check…' : 'Start watching this area'}</button>
      {!store.emailAvailable && <p className="panel-text">Alerts show on the Watch button in the top bar the next time you open GeoClass.</p>}
    </form>
  );
}

function runSummary(r: MonitorRun): string {
  if (r.status === 'cloudy') return 'Too cloudy to measure this time.';
  if (r.status === 'failed') return 'The check failed. It will be tried again.';
  const crossed = (r.changes ?? []).filter((c) => c.crossed);
  if (!crossed.length) return 'No class moved past its limit.';
  return crossed.map((c) => `${c.class} ${sign(c.change_ha)}${ha(c.change_ha)} ha`).join(', ');
}

function MonitorItem({ m, store, onShow }: { m: AreaMonitor; store: MonitorStore; onShow: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = m.runs[0];
  const alerting = hasUnseenAlert(m);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(humanizeError((e as Error).message)); } finally { setBusy(false); }
  };

  return (
    <li data-alert={alerting || undefined}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4>{m.name}</h4>
          <p>{Math.round(m.area_ha).toLocaleString()} ha, checked every {m.cadence === 'weekly' ? 'week' : 'month'}. Next check {day(m.next_run_at)}.</p>
          {m.email && !m.email_confirmed && <p>Waiting for you to confirm the email address.</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="gc-btn gc-btn-sm" onClick={onShow}>Show on map</button>
          <button type="button" className="gc-btn gc-btn-sm" disabled={busy} onClick={() => act(() => store.run(m.id))}>{busy ? 'Working…' : 'Check now'}</button>
          {confirming
            ? <button type="button" className="gc-btn gc-btn-sm gc-btn-danger" disabled={busy} onClick={() => act(() => store.remove(m.id))}>Stop and delete history</button>
            : <button type="button" className="gc-btn gc-btn-sm" onClick={() => setConfirming(true)}>Stop</button>}
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!last && <p>No check has run yet.</p>}
      {last && (
        <>
          <p className="monitor-latest">
            <b>{runSummary(last)}</b> <span>{day(last.ran_at)}</span>
            {alerting && <button type="button" onClick={() => act(() => store.markSeen(m.id))}>Mark as seen</button>}
          </p>
          {last.status === 'ok' && last.changes && (
            <table className="cover-table">
              <thead><tr><th>Class</th><th>Year before, ha</th><th>Now, ha</th><th>Change</th><th>Limit</th></tr></thead>
              <tbody>
                {last.changes.map((c) => (
                  <tr key={c.class} data-crossed={c.crossed || undefined}>
                    <td>{c.class}</td><td>{ha(c.before_ha)}</td><td>{ha(c.now_ha)}</td>
                    <td>{c.change_pct === null ? 'new' : `${sign(c.change_pct)}${Math.abs(c.change_pct).toFixed(1)}%`}</td><td>{c.limit_pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {m.runs.length > 1 && (
            <details>
              <summary>Earlier checks ({m.runs.length - 1})</summary>
              <ul>{m.runs.slice(1).map((r) => <li key={r.id}><span>{day(r.ran_at)}</span> {runSummary(r)}</li>)}</ul>
            </details>
          )}
        </>
      )}
    </li>
  );
}
