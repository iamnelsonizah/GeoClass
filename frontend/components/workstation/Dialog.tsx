'use client';

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/** Modal built on the native <dialog>, which handles focus, Escape and the backdrop for us. */
export default function Dialog({
  open,
  onClose,
  title,
  size = 'md',
  bare = false,
  actions,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  size?: 'sm' | 'md' | 'lg' | 'full';
  /** No header row; the title is still announced to screen readers */
  bare?: boolean;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`gc-dialog gc-dialog-${size}`}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
    >
      {open && (
        <div className="gc-dialog-body">
          {!bare && (
            <header className="gc-dialog-head">
              <h2>{title}</h2>
              <div className="flex items-center gap-2">
                {actions}
                <button type="button" className="gc-icon-btn" onClick={() => ref.current?.close()} aria-label="Close">
                  <X />
                </button>
              </div>
            </header>
          )}
          {children}
        </div>
      )}
    </dialog>
  );
}
