'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type TourPanel = 'map' | 'setup' | 'results';
interface Step { target: string; panel: TourPanel; title: string; body: string; needsResults?: boolean }

const STEPS: Step[] = [
  { target: 'map', panel: 'map', title: 'This is Lokoja, Nigeria', body: 'The Niger and Benue rivers meet here. The yellow outline is the study area. An analysis of it has just started.' },
  { target: 'draw', panel: 'map', title: 'Choose your own area', body: 'Draw a rectangle or trace a shape here. You can also search for a place or import a boundary file.' },
  { target: 'setup', panel: 'setup', title: 'Set the dates and run it', body: 'Pick a period, then press the button below. A dry season gives the clearest images.' },
  { target: 'results', panel: 'results', needsResults: true, title: 'Read the result', body: 'Each class with its area, its share and how sure the classifier is about it.' },
  { target: 'correct', panel: 'results', needsResults: true, title: 'Fix what looks wrong', body: 'Click a mislabelled spot, choose the right class and run it again. The classifier learns from your corrections.' },
  { target: 'next', panel: 'results', needsResults: true, title: 'Take it further', body: 'Compare with another year, or watch the area and be told when forest, water or urban cover shifts.' },
  { target: 'search', panel: 'map', title: 'Find anything from here', body: 'Search places, layers, tools and saved analyses. The shortcut is ⌘K, or Ctrl K on Windows.' },
];

/** Points at one part of the screen at a time while the Lokoja example runs. */
export default function Tour({ onPanel, onEnd, hasResults, failed }: { onPanel: (p: TourPanel) => void; onEnd: () => void; hasResults: boolean; failed: boolean }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [cardSize, setCardSize] = useState({ w: 320, h: 190 });
  const card = useRef<HTMLDivElement>(null);
  const step = STEPS[i];
  const waiting = !!step.needsResults && !hasResults;
  const showPanel = useRef(onPanel);
  useEffect(() => { showPanel.current = onPanel; });

  useEffect(() => { showPanel.current(step.panel); }, [step.panel]);

  // Follow the target: panels slide, results arrive, the window resizes
  useEffect(() => {
    let frame = 0;
    let scrolledTo: Element | null = null;
    const tick = () => {
      const el = waiting ? null : [...document.querySelectorAll(`[data-tour="${step.target}"]`)].find((e) => e.getClientRects().length > 0);
      if (el && scrolledTo !== el) { el.scrollIntoView({ block: 'nearest' }); scrolledTo = el; }
      const r = el?.getBoundingClientRect();
      setRect((old) => {
        if (!r) return null;
        const top = Math.max(r.top, 0);
        const left = Math.max(r.left, 0);
        const next = { top, left, width: Math.min(r.right, innerWidth) - left, height: Math.min(r.bottom, innerHeight) - top };
        return old && old.top === next.top && old.left === next.left && old.width === next.width && old.height === next.height ? old : next;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [step.target, waiting]);

  useLayoutEffect(() => {
    if (card.current) setCardSize({ w: card.current.offsetWidth, h: card.current.offsetHeight });
  }, [i, waiting, failed]);

  const onEndRef = useRef(onEnd);
  useEffect(() => { onEndRef.current = onEnd; });
  useEffect(() => {
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onEndRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Beside the target where there is room, else under, over, or inside its lower edge
  const place = (): React.CSSProperties => {
    const gap = 14;
    const { w, h } = cardSize;
    const vw = typeof window === 'undefined' ? 1200 : window.innerWidth;
    const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
    if (!rect) return { left: Math.max(12, (vw - w) / 2), top: Math.max(12, (vh - h) / 2) };
    const clampX = (x: number) => Math.min(Math.max(12, x), vw - w - 12);
    const clampY = (y: number) => Math.min(Math.max(12, y), vh - h - 12);
    if (rect.left + rect.width + gap + w < vw) return { left: rect.left + rect.width + gap, top: clampY(rect.top) };
    if (rect.left - gap - w > 0) return { left: rect.left - gap - w, top: clampY(rect.top) };
    if (rect.top + rect.height + gap + h < vh) return { left: clampX(rect.left), top: rect.top + rect.height + gap };
    if (rect.top - gap - h > 0) return { left: clampX(rect.left), top: rect.top - gap - h };
    return { left: clampX(rect.left + (rect.width - w) / 2), top: vh - h - 72 };
  };

  const last = i === STEPS.length - 1;
  return (
    <div className="tour" data-dim={!rect || undefined}>
      {rect && <div className="tour-hole" style={{ top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8 }} />}
      <div ref={card} tabIndex={-1} className="tour-card" style={place()} role="dialog" aria-label={`Tour, step ${i + 1} of ${STEPS.length}`}>
        <p className="tour-count">{i + 1} of {STEPS.length}</p>
        <h2>{step.title}</h2>
        <p>{step.body}</p>
        {waiting && <p className="tour-wait" role="status">{failed ? 'The example could not finish just now. You can run it again from the left panel.' : 'The example is still running. This step opens as soon as the result is in.'}</p>}
        <div className="flex items-center gap-2">
          {!last && <button type="button" className="tour-skip" onClick={onEnd}>Skip tour</button>}
          {i > 0 && <button type="button" className="gc-btn gc-btn-sm" onClick={() => setI(i - 1)}>Back</button>}
          <button type="button" className="gc-btn gc-btn-sm gc-btn-primary" onClick={() => (last ? onEnd() : setI(i + 1))}>{last ? 'Start exploring' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
