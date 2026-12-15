'use client';

import { useEffect } from 'react';

export function ConfirmSheet({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="mobile-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-sheet-title"
      onClick={() => !busy && onCancel()}
    >
      <div className="mobile-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="mobile-sheet-handle" />
        <p className="eyebrow" style={{ color: tone === 'danger' ? 'var(--danger)' : 'var(--accent)' }}>
          Confirm Action
        </p>
        <h2 id="confirm-sheet-title" className="card-title" style={{ fontSize: '1.18rem', margin: '0.25rem 0 0.45rem' }}>
          {title}
        </h2>
        <p className="muted" style={{ marginBottom: '1.25rem' }}>{description}</p>
        <div className="button-row" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            style={{ flex: 1 }}
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
