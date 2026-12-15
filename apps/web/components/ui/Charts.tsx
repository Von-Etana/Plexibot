'use client';

import { useId } from 'react';

export function MiniSparkline({
  values,
  color = 'var(--accent)',
  height = 36,
}: {
  values: number[];
  color?: string;
  height?: number;
}) {
  const gradId = useId();
  const safe = values.length > 1 ? values : [1, 1.02, 0.99, 1.04, 1.01, 1.06];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const spread = Math.max(0.0001, max - min);
  const width = 104;
  const pts = safe.map((v, i) => {
    const x = (i / Math.max(1, safe.length - 1)) * width;
    const y = height - 4 - ((v - min) / spread) * (height - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const last = pts[pts.length - 1]?.split(',') ?? ['104', '16'];
  const area = `0,${height} ${pts.join(' ')} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      role="img"
      aria-hidden="true"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${gradId})`} />
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last[0]} cy={last[1]} r="2.8" fill={color} />
    </svg>
  );
}

export function EquityAreaChart({
  points,
  accentColor = '#F4DF56',
}: {
  points: Array<{ equity: number; createdAt: string }>;
  accentColor?: string;
}) {
  const gradId = useId();
  const width = 620;
  const height = 215;
  const padTop = 18;
  const padBottom = 26;

  if (points.length < 2) {
    return (
      <div className="empty-chart">
        <p className="muted" style={{ margin: 0 }}>
          Equity history will appear after account snapshots are recorded.
        </p>
      </div>
    );
  }

  const values = points.map((p) => p.equity);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = Math.max(1, max - min);

  const coords = points.map((p, i) => {
    const x = (i / Math.max(1, points.length - 1)) * width;
    const y = padTop + (1 - (p.equity - min) / spread) * (height - padTop - padBottom);
    return { x, y, equity: p.equity, createdAt: p.createdAt };
  });

  const lineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaStr = `0,${height - padBottom} ${lineStr} ${width},${height - padBottom}`;
  const last = coords[coords.length - 1];

  // Subtle background histogram bars inspired by the mobile & desktop reference charts
  const barCount = Math.min(36, Math.max(16, points.length * 2));
  const bars = Array.from({ length: barCount }, (_, idx) => {
    const src = coords[Math.floor((idx / barCount) * coords.length)] ?? coords[0];
    const ratio = (src.equity - min) / spread;
    const barH = 14 + ratio * 52 + ((idx * 17) % 14);
    const barX = (idx / barCount) * width;
    return { x: barX, h: Math.min(82, barH) };
  });

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height="220"
      role="img"
      aria-label="Account equity history chart"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
        </linearGradient>
      </defs>

      {[0.25, 0.5, 0.75, 1].map((step) => {
        const y = padTop + step * (height - padTop - padBottom);
        return (
          <line
            key={step}
            x1="0"
            x2={width}
            y1={y}
            y2={y}
            stroke="var(--border)"
            strokeDasharray={step === 1 ? undefined : '3 6'}
          />
        );
      })}

      {bars.map((b, i) => (
        <rect
          key={i}
          x={b.x}
          y={height - padBottom - b.h}
          width={Math.max(4, width / barCount - 6)}
          height={b.h}
          rx="2"
          fill="var(--text)"
          opacity="0.06"
        />
      ))}

      <polygon points={areaStr} fill={`url(#${gradId})`} />
      <polyline
        points={lineStr}
        fill="none"
        stroke={accentColor}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {last && (
        <>
          <circle cx={last.x} cy={last.y} r="7" fill={accentColor} opacity="0.24" />
          <circle cx={last.x} cy={last.y} r="3.8" fill={accentColor} stroke="#060608" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}

export function RiskArcGauge({
  percent,
  color = '#F4DF56',
  label,
}: {
  percent: number;
  color?: string;
  label: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 36;
  const cx = 48;
  const cy = 46;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - clamped / 100);

  return (
    <svg
      viewBox="0 0 96 54"
      width="96"
      height="54"
      role="img"
      aria-label={`${label}: ${clamped.toFixed(0)}%`}
      style={{ flexShrink: 0 }}
    >
      <path
        d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none"
        stroke="var(--border-strong)"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <path
        d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={arcLen}
        strokeDashoffset={dashOffset}
        style={{ transition: 'stroke-dashoffset 0.45s cubic-bezier(0.165, 0.84, 0.44, 1)' }}
      />
    </svg>
  );
}

export function RadialRingGauge({
  percent,
  label,
  sublabel,
  color = '#F5A623',
}: {
  percent: number;
  label: string;
  sublabel: string;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 44;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);

  return (
    <div style={{ position: 'relative', width: 112, height: 112, margin: '0 auto' }}>
      <svg viewBox="0 0 112 112" width="112" height="112" role="img" aria-label={`${label} ${clamped}%`}>
        <circle cx="56" cy="56" r={r} fill="none" stroke="var(--border-strong)" strokeWidth="9" />
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform="rotate(-90 56 56)"
          style={{ transition: 'stroke-dashoffset 0.5s ease' }}
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
        }}
      >
        <strong className="tabular" style={{ fontSize: '1.15rem', lineHeight: 1.1 }}>
          {label}
        </strong>
        <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{sublabel}</span>
      </div>
    </div>
  );
}

export function ConcentricProfitBubbles({
  tiers,
}: {
  tiers: Array<{ label: string; value: string }>;
}) {
  const radii = [92, 72, 52, 34];
  const fills = [
    'rgba(245, 166, 35, 0.16)',
    'rgba(245, 166, 35, 0.30)',
    'rgba(245, 166, 35, 0.52)',
    'rgba(245, 166, 35, 0.90)',
  ];
  const items = tiers.slice(0, 4);

  return (
    <svg
      viewBox="0 0 220 200"
      width="100%"
      height="196"
      role="img"
      aria-label="HWM commission tier breakdown"
      style={{ display: 'block', margin: '0 auto', maxWidth: 240 }}
    >
      {items.map((tier, idx) => {
        const r = radii[idx] ?? 32;
        const cy = 192 - r;
        const textY = idx === items.length - 1 ? cy + 4 : cy - r + 18;
        return (
          <g key={tier.label}>
            <circle cx="110" cy={cy} r={r} fill={fills[idx]} />
            <text
              x="110"
              y={textY}
              textAnchor="middle"
              fill={idx === items.length - 1 ? '#060608' : '#F3F6FA'}
              fontSize="11"
              fontWeight="700"
              fontFamily="var(--font-mono), monospace"
            >
              {tier.value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
