'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Dialog from './Dialog';
import TransitionSankey, { type TransitionFlow } from './TransitionSankey';
import { api } from '@/lib/api';
import { humanizeError } from '@/lib/geo';
import { ClassData, LULC_CLASS_NAMES, LULC_COLORS, ResultMeta } from './types';

const CompareMaps = dynamic(() => import('./CompareMaps'), { ssr: false, loading: () => <div className="compare-maps" /> });

export interface ComparableArea { id: string; name: string; coords: number[][] }
export interface CompareResult { statistics: Record<string, ClassData>; totalAreaHa: number; tileUrl: string; meta: ResultMeta }
interface Side { areaId: string; start: string; end: string }

interface ClassifyResponse extends ResultMeta { statistics: Record<string, ClassData>; total_area_ha: number; tile_url: string }

/** Same dates, n years earlier. 29 February becomes the 28th. */
const yearsBack = (date: string, n: number) => `${Number(date.slice(0, 4)) - n}${date.slice(4).replace('-02-29', '-02-28')}`;
const FIRST_YEAR = 2017;
const ha = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: Math.abs(v) < 10 ? 1 : 0 });
const signed = (v: number, digits?: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${digits === undefined ? ha(Math.abs(v)) : Math.abs(v).toFixed(digits)}`;

export default function CompareView({
  open, onClose, areas, start, end, settings, current,
}: {
  open: boolean;
  onClose: () => void;
  /** The area on the map comes first */
  areas: ComparableArea[];
  start: string;
  end: string;
  /** Classifier settings sent with both runs, so only place or time differs */
  settings: Record<string, unknown>;
  /** Result already on the map for areas[0] and start/end, reused instead of running again */
  current: CompareResult | null;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Compare land cover" size="full">
      <Compare areas={areas} start={start} end={end} settings={settings} current={current} />
    </Dialog>
  );
}

function Compare({ areas, start, end, settings, current }: Omit<React.ComponentProps<typeof CompareView>, 'open' | 'onClose'>) {
  const back = Math.max(1, Math.min(4, Number(start.slice(0, 4)) - FIRST_YEAR));
  const [sides, setSides] = useState<[Side, Side]>([
    { areaId: areas[0]?.id ?? '', start: yearsBack(start, back), end: yearsBack(end, back) },
    { areaId: areas[0]?.id ?? '', start, end },
  ]);
  const [results, setResults] = useState<[CompareResult | null, CompareResult | null]>([null, current]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCover, setShowCover] = useState(true);
  const [flows, setFlows] = useState<{ matrix: TransitionFlow[] } | null>(null);
  const [flowsBusy, setFlowsBusy] = useState(false);

  const areaOf = (s: Side) => areas.find((a) => a.id === s.areaId) ?? areas[0];
  const sameArea = sides[0].areaId === sides[1].areaId;
  const sameEverything = sameArea && sides[0].start === sides[1].start && sides[0].end === sides[1].end;
  const isCurrent = (s: Side) => !!current && s.areaId === areas[0]?.id && s.start === start && s.end === end;
  const badDates = sides.some((s) => !s.start || !s.end || s.start >= s.end);

  const change = (i: 0 | 1, patch: Partial<Side>) => {
    const next: [Side, Side] = [...sides];
    next[i] = { ...next[i], ...patch };
    setSides(next);
    const kept: [CompareResult | null, CompareResult | null] = [...results];
    kept[i] = isCurrent(next[i]) ? current : null;
    setResults(kept);
    setFlows(null);
    setError(null);
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    const settled = await Promise.allSettled(sides.map(async (s, i) => {
      if (results[i]) return results[i]!;
      const r = await api<ClassifyResponse>('/api/gee/classify', { body: { ...settings, coords: areaOf(s).coords, start_date: s.start, end_date: s.end } });
      return { statistics: r.statistics, totalAreaHa: r.total_area_ha, tileUrl: r.tile_url, meta: r } satisfies CompareResult;
    }));
    setResults(settled.map((r) => (r.status === 'fulfilled' ? r.value : null)) as [CompareResult | null, CompareResult | null]);
    const failed = settled.findIndex((r) => r.status === 'rejected');
    if (failed >= 0) {
      const reason = (settled[failed] as PromiseRejectedResult).reason;
      setError(`${failed === 0 ? 'Left' : 'Right'} side: ${humanizeError(reason?.message ?? 'the classification failed.')}`);
    }
    setBusy(false);
  };

  const loadFlows = async () => {
    setFlowsBusy(true);
    try {
      setFlows(await api('/api/ai/deep-change-detection', {
        body: {
          coords: areaOf(sides[0]).coords,
          baseline_start_date: sides[0].start, baseline_end_date: sides[0].end,
          target_start_date: sides[1].start, target_end_date: sides[1].end,
        },
      }));
    } catch (e) {
      setError(humanizeError((e as Error).message));
    } finally {
      setFlowsBusy(false);
    }
  };

  const [a, b] = results;
  const rows = useMemo(() => {
    if (!a || !b) return [];
    return LULC_CLASS_NAMES.map((name) => {
      const x = a.statistics[name];
      const y = b.statistics[name];
      return { name, aHa: x?.area_ha ?? 0, bHa: y?.area_ha ?? 0, aPct: x?.percentage ?? 0, bPct: y?.percentage ?? 0 };
    })
      .filter((r) => r.aHa > 0 || r.bHa > 0)
      .map((r) => ({ ...r, dHa: r.bHa - r.aHa, dPct: r.bPct - r.aPct }))
      .sort((r, s) => Math.abs(sameArea ? s.dHa : s.dPct) - Math.abs(sameArea ? r.dHa : r.dPct));
  }, [a, b, sameArea]);

  const biggest = Math.max(...rows.map((r) => Math.abs(sameArea ? r.dHa : r.dPct)), 1e-6);
  const sideTitle = (s: Side) => (sameArea ? `${s.start} to ${s.end}` : `${areaOf(s).name}, ${s.start} to ${s.end}`);

  const downloadCsv = () => {
    const quote = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [
      ['Class', `${sideTitle(sides[0])} (ha)`, `${sideTitle(sides[1])} (ha)`, 'Change (ha)', 'Left share (%)', 'Right share (%)'],
      ...rows.map((r) => [r.name, r.aHa.toFixed(2), r.bHa.toFixed(2), r.dHa.toFixed(2), r.aPct, r.bPct]),
    ].map((l) => l.map(quote).join(','));
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `geoclass-comparison-${sides[0].start}-${sides[1].start}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const accuracy = [a, b].map((r) => r?.meta.validation_accuracy).filter((v): v is number => v != null);

  return (
    <div className="compare">
      <div className="compare-setup">
        {sides.map((s, i) => (
          <fieldset key={i} disabled={busy}>
            <legend>{i === 0 ? 'Left' : 'Right'}</legend>
            <label>
              <span>Area</span>
              <select className="gc-field" value={s.areaId} onChange={(e) => change(i as 0 | 1, { areaId: e.target.value })}>
                {areas.map((ar) => <option key={ar.id} value={ar.id}>{ar.name}</option>)}
              </select>
            </label>
            <label><span>From</span><input className="gc-field" type="date" value={s.start} onChange={(e) => change(i as 0 | 1, { start: e.target.value })} /></label>
            <label><span>To</span><input className="gc-field" type="date" value={s.end} onChange={(e) => change(i as 0 | 1, { end: e.target.value })} /></label>
          </fieldset>
        ))}
        <button type="button" className="gc-btn gc-btn-primary" onClick={run} disabled={busy || sameEverything || badDates || (!!a && !!b)}>
          {busy ? 'Comparing…' : a && b ? 'Up to date' : 'Compare'}
        </button>
      </div>
      <div className="compare-hints">
        {areas.length === 1 && <p>To compare with another place, save an analysis there first and it will be listed under Area.</p>}
        {sameEverything && <p>Both sides are the same. Change a date or an area.</p>}
        {badDates && <p>Each end date must come after its start date.</p>}
        {error && <p className="is-error" role="alert">{error}</p>}
      </div>

      <CompareMaps
        linked={sameArea}
        showCover={showCover}
        left={{ title: sideTitle(sides[0]), coords: areaOf(sides[0]).coords, tileUrl: a?.tileUrl, busy: busy && !a }}
        right={{ title: sideTitle(sides[1]), coords: areaOf(sides[1]).coords, tileUrl: b?.tileUrl, busy: busy && !b }}
      />

      {!(a && b) && !busy && !error && <p className="compare-results panel-text">Press Compare to classify both sides. The change in hectares for each class appears here.</p>}
      {a && b && (
        <div className="compare-results">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="panel-headline">
              {sameArea
                ? `${rows[0].name} changed most: ${signed(rows[0].dHa)} ha`
                : `${rows[0].name} differs most: ${signed(rows[0].dPct, 0)} percentage points on the right`}
            </h3>
            <div className="flex gap-2">
              <button type="button" className="gc-btn gc-btn-sm" aria-pressed={!showCover} onClick={() => setShowCover(!showCover)}>{showCover ? 'Hide land cover' : 'Show land cover'}</button>
              <button type="button" className="gc-btn gc-btn-sm" onClick={downloadCsv}>Save as CSV</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="cover-table compare-table">
              <thead>
                <tr><th>Class</th><th>Left, ha</th><th>Right, ha</th><th>Change, ha</th>{!sameArea && <th>Share, points</th>}<th className="compare-bar-col" aria-hidden="true" /></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = sameArea ? r.dHa : r.dPct;
                  const w = (Math.abs(d) / biggest) * 50;
                  return (
                    <tr key={r.name}>
                      <td><i style={{ background: LULC_COLORS[r.name] }} />{r.name}</td>
                      <td>{ha(r.aHa)}</td>
                      <td>{ha(r.bHa)}</td>
                      <td><b>{signed(r.dHa)}</b></td>
                      {!sameArea && <td><b>{signed(r.dPct, 1)}</b></td>}
                      <td className="compare-bar-col" aria-hidden="true"><span><i style={{ width: `${w}%`, left: d < 0 ? `${50 - w}%` : '50%', background: LULC_COLORS[r.name] }} /></span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="panel-text">
            Each side is classified on its own, so part of any difference is classifier error rather than real change.
            {accuracy.length === 2 && ` On test points kept aside the two maps scored ${Math.round(accuracy[0])}% and ${Math.round(accuracy[1])}%.`}
            {a && b && !a.meta.embedding_year !== !b.meta.embedding_year && ' Only one of these periods covers about a year, so the two maps were made from slightly different data. Two periods of the same length compare better.'}
            {' '}Trust large shifts over small ones, and compare the same season.
          </p>
          {sameArea && (
            <section className="mt-4">
              {!flows ? (
                <button type="button" className="gc-btn" onClick={loadFlows} disabled={flowsBusy}>{flowsBusy ? 'Measuring…' : 'Show what changed into what'}</button>
              ) : (
                <>
                  <h3 className="panel-subtitle">What changed into what</h3>
                  <p className="panel-text mb-3">Measured pixel by pixel from Dynamic World labels, so totals can differ from the table above.</p>
                  <TransitionSankey matrix={flows.matrix} fromPeriod={sides[0].start.slice(0, 4)} toPeriod={sides[1].start.slice(0, 4)} />
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
