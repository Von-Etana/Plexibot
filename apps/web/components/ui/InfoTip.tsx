'use client';

import { useState } from 'react';

export function InfoTip({
  label,
  text,
}: {
  label: string;
  text: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <span className="info-tip-wrap">
      <button
        type="button"
        className="info-tip-btn"
        aria-label={`What is ${label}?`}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        ?
      </button>
      {open && (
        <span className="info-tip-pop" role="note">
          <strong>{label}:</strong> {text}
        </span>
      )}
    </span>
  );
}
