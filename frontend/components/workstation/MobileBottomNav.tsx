'use client';

import React from 'react';

export type MobilePanel = 'map' | 'setup' | 'results' | 'layers';
const TABS: { id: MobilePanel; label: string }[] = [
  { id: 'map', label: 'Map' },
  { id: 'setup', label: 'Set up' },
  { id: 'results', label: 'Results' },
  { id: 'layers', label: 'Layers' },
];

/** Bottom tabs for phones and tablets (hidden ≥ 1024 px in globals.css). */
export default function MobileBottomNav({ active, onSelect }: { active: MobilePanel; onSelect: (panel: MobilePanel) => void }) {
  return (
    <nav className="mobile-bottom-nav" aria-label="Workspace panels">
      {TABS.map((t) => (
        <button key={t.id} type="button" onClick={() => onSelect(t.id)} aria-pressed={active === t.id}>{t.label}</button>
      ))}
    </nav>
  );
}
