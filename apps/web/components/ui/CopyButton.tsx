'use client';

import { useState } from 'react';

export function CopyButton({
  value,
  label = 'Copy',
  copiedLabel = 'Copied ✓',
  className = 'btn btn-secondary',
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }

  return (
    <button
      type="button"
      className={className}
      style={{ minHeight: '2.1rem', padding: '0.3rem 0.8rem', fontSize: '0.78rem' }}
      onClick={() => void handleCopy()}
    >
      {copied ? copiedLabel : label}
    </button>
  );
}
