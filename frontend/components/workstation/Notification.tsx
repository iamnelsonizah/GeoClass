'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';

/** Message over the map. Confirmations leave by themselves after 6 s; errors stay until dismissed. */
export default function Notification({ type, message, onDismiss }: { type: 'error' | 'success'; message: string; onDismiss: () => void }) {
  useEffect(() => {
    if (type !== 'success') return;
    const timer = setTimeout(onDismiss, 6000);
    return () => clearTimeout(timer);
  }, [type, message, onDismiss]);

  return (
    <div role={type === 'error' ? 'alert' : 'status'} className="map-notice" data-type={type}>
      <p>{message}</p>
      <button type="button" className="gc-icon-btn" onClick={onDismiss} aria-label="Dismiss"><X /></button>
    </div>
  );
}
