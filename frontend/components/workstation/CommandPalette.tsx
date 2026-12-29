'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import Dialog from './Dialog';
import { coordinateSuggestion, searchPlaces } from '@/lib/places';
import type { LocationSuggestion } from './types';

export interface Command {
  id: string;
  group: 'Actions' | 'Tools' | 'Layers' | 'Saved analyses';
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}
type Row = { id: string; group: string; label: string; hint?: string; run: () => void };

/** Every word typed has to appear somewhere; matches at the start of the label come first. */
function matches(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands.filter((c) => c.group === 'Actions' || c.group === 'Saved analyses');
  return commands
    .filter((c) => { const t = `${c.label} ${c.group} ${c.keywords ?? ''}`.toLowerCase(); return words.every((w) => t.includes(w)); })
    .sort((a, b) => Number(b.label.toLowerCase().startsWith(words[0])) - Number(a.label.toLowerCase().startsWith(words[0])));
}

export default function CommandPalette({ open, onClose, commands, onPlace }: { open: boolean; onClose: () => void; commands: Command[]; onPlace: (p: LocationSuggestion) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Search" size="md" bare>
      <Palette commands={commands} onPlace={onPlace} onClose={onClose} />
    </Dialog>
  );
}

function Palette({ commands, onPlace, onClose }: { commands: Command[]; onPlace: (p: LocationSuggestion) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<{ query: string; places: LocationSuggestion[]; failed?: boolean }>({ query: '', places: [] });
  const list = useRef<HTMLUListElement>(null);
  const q = query.trim();
  const typedCoordinate = useMemo(() => coordinateSuggestion(q), [q]);
  const wantsPlaces = q.length >= 3 && !typedCoordinate;

  useEffect(() => {
    if (!wantsPlaces) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      searchPlaces(q, ctrl.signal)
        .then((places) => setFound({ query: q, places }))
        .catch((e) => { if (e.name !== 'AbortError') setFound({ query: q, places: [], failed: true }); });
    }, 350);
    return () => { window.clearTimeout(id); ctrl.abort(); };
  }, [q, wantsPlaces]);

  const places = typedCoordinate ? [typedCoordinate] : wantsPlaces && found.query === q ? found.places : [];
  const order = q ? ['Tools', 'Layers', 'Actions', 'Saved analyses'] : ['Saved analyses', 'Actions'];
  const hits = matches(commands, q);
  const rows: Row[] = [
    ...order.flatMap((g) => hits.filter((c) => c.group === g).slice(0, 6)),
    ...places.map((p) => ({
      id: `place-${p.id}`, group: 'Places', label: p.shortLabel,
      hint: p.type === 'coordinate' ? 'Go to these coordinates' : p.label.split(',').slice(1, 4).join(',').trim(),
      run: () => onPlace(p),
    })),
  ];
  const index = Math.min(active, Math.max(rows.length - 1, 0));

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  // Close first: some actions open another dialog
  const choose = (row?: Row) => { if (row) { onClose(); row.run(); } };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((index + 1) % Math.max(rows.length, 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((index - 1 + rows.length) % Math.max(rows.length, 1)); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); choose(rows[index]); }
  };

  const status = !wantsPlaces ? null : found.query !== q ? 'Searching places…' : found.failed ? 'Place search is not answering right now.' : null;

  return (
    <div className="palette">
      <div className="palette-input">
        <Search aria-hidden="true" />
        <input
          autoFocus
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
          placeholder="Search places, layers, tools and saved analyses"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={rows[index] ? `palette-${index}` : undefined}
          aria-label="Search"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="button" onClick={onClose}>Close</button>
      </div>
      <ul ref={list} id="palette-list" role="listbox" aria-label="Results">
        {rows.map((row, i) => (
          <React.Fragment key={row.id}>
            {(i === 0 || rows[i - 1].group !== row.group) && <li role="presentation" className="palette-group">{row.group}</li>}
            <li id={`palette-${i}`} role="option" aria-selected={i === index} onMouseMove={() => i !== index && setActive(i)} onClick={() => choose(row)}>
              <span>{row.label}</span>{row.hint && <small>{row.hint}</small>}
            </li>
          </React.Fragment>
        ))}
        {!rows.length && !status && <li role="presentation" className="palette-empty">Nothing matches “{q}”.</li>}
        {status && <li role="presentation" className="palette-empty">{status}</li>}
      </ul>
    </div>
  );
}
