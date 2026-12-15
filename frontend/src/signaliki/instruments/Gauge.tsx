import './instruments.css';
export function Gauge({
  value,
  max,
  label,
  unit = '%',
}: {
  value: number;
  max: number;
  label: string;
  unit?: string;
}) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <svg
      viewBox="-110 -116 220 140"
      role="img"
      aria-label={label + ' ' + value + unit}
      className="sl-gauge"
      fill="currentColor"
    >
      <path
        d="M-91-42A100 100 0 0 1 91-42"
        fill="none"
        stroke="var(--line)"
        strokeWidth="9"
      />
      {Array.from({ length: 41 }, (_, i) => (
        <g key={i} transform={`rotate(${i * 3.25 - 65})`}>
          <path
            d={i % 5 ? 'M0-104v8' : 'M0-108v16'}
            stroke={i <= ratio * 40 ? 'currentColor' : 'var(--edge)'}
            strokeWidth={i % 5 ? 1 : 2.5}
          />
          {i % 10 === 0 && (
            <text y="-76" fontSize="12" textAnchor="middle">
              {(max * i) / 40}
            </text>
          )}
        </g>
      ))}
      <path
        className="needle"
        d="M-3 5L0-95L3 5Z"
        fill="var(--accent)"
        stroke="var(--night)"
        style={{ transform: `rotate(${ratio * 130 - 65}deg)` }}
      />
      <circle r="8" fill="var(--panel)" stroke="currentColor" />
      <circle r="3" />
      <text x="-99" y="16" fontSize="18">
        {label}
      </text>
      <text x="99" y="16" fontSize="18" textAnchor="end">
        {value}
        {unit}
      </text>
    </svg>
  );
}
