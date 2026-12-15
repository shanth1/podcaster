import { memo } from 'react';

function SolarWing({ x, wide }: { x: number; wide: boolean }) {
  return (
    <g transform={`translate(${x} 0) scale(${wide ? 1 : 0.53})`}>
      {[-1, 1].map((side) => (
        <g
          key={side}
          transform={`scale(1 ${side === 1 && !wide ? 0.42 : side})`}
        >
          <path d="M-8 0H8v204H-8z" fill="var(--edge)" />
          <path d="M0 0V200" stroke="var(--paper)" strokeWidth="4" />
          <path d="M-58 52H58v8H-58zM-58 181H58v8H-58z" />
          <path
            d="M-8 22l-48 54M8 22l48 54"
            stroke="var(--edge)"
            strokeWidth="4"
          />
          <path d="M-6 28h12v18H-6zM-6 99h12v40H-6zM-6 193h12v18H-6z" />
          {[-1, 1].map((dir) => (
            <g key={dir} transform={`translate(${dir * 45} 0)`}>
              <rect x="-32" y="28" width="64" height="180" rx="3" />
              <rect x="-28" y="32" width="56" height="172" fill="#37446b" />
              <path
                d="M-18 33V204M-9 33V204M9 33V204M18 33V204"
                strokeWidth="1"
                stroke="var(--blue)"
              />
              <path
                d="M0 35V204"
                strokeWidth="55"
                strokeDasharray="1 9"
                stroke="var(--blue)"
              />
              <path
                d="M0 32V204M-29 75h58M-29 115h58M-29 155h58"
                stroke="#bac8ee"
              />
              <path
                d="M-27 90L27 36v24L-27 114Z"
                stroke="none"
                fill="#fff"
                opacity=".12"
              />
            </g>
          ))}
        </g>
      ))}
      <rect x="-20" y="-19" width="40" height="38" rx="8" />
      <circle r="12" fill="var(--edge)" />
      <circle r="6" />
    </g>
  );
}

export function Truss({
  width,
  y,
  wide,
}: {
  width: number;
  y: number;
  wide: boolean;
}) {
  const offset = wide ? 106 : 65;
  const span = width - offset * 2;
  return (
    <g transform={`translate(0 ${y})`}>
      <rect x={offset} y="-12" width={span} height="24" fill="var(--edge)" />
      <path
        d={`M${offset} -8h${span}M${offset} 8h${span}`}
        stroke="var(--paper)"
        strokeWidth="4"
      />
      <path d={`M${offset} 0h${span}`} strokeWidth="12" strokeDasharray="4 7" />
      {[offset, width - offset].map((x) => (
        <SolarWing key={x} x={x} wide={wide} />
      ))}
    </g>
  );
}

export const Sky = memo(function Sky() {
  return (
    <svg className="sky" aria-hidden="true" width="100%" height="100%">
      <defs>
        <pattern
          id="stars"
          patternTransform="rotate(19)"
          width="367"
          height="277"
          patternUnits="userSpaceOnUse"
        >
          {Array.from({ length: 42 }, (_, i) => (
            <text
              key={i}
              x={Math.abs(Math.sin(i * 12.01) * 8675) % 355}
              y={12 + ((i * 37.412838) % 260)}
              fontSize={i % 13 === 0 ? 14 : 10}
              fill="currentColor"
            >
              {i % 13 === 0 ? '+' : i % 9 === 0 ? '○' : '.'}
            </text>
          ))}
        </pattern>
        <pattern
          id="surface"
          width="90"
          height="40"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-15)"
        >
          <text y="12">· : + . · o</text>
          <text y="24">. · · : × ·</text>
          <text y="36"> · o · : · .</text>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#stars)" opacity=".75" />
      <g fill="none" stroke="var(--line)">
        <ellipse
          cx="50%"
          cy="53%"
          rx="62%"
          ry="37%"
          style={{ transformOrigin: 'center', transform: 'rotate(-14deg)' }}
          strokeDasharray="4 7"
        />
        <ellipse
          cx="50%"
          cy="53%"
          rx="59%"
          ry="36%"
          style={{ transformOrigin: 'center', transform: 'rotate(-14deg)' }}
        />
        <svg
          overflow="visible"
          x="64%"
          y="73%"
          width="50%"
          height="50%"
          viewBox="0 0 500 500"
          preserveAspectRatio="xMaxYMin slice"
        >
          <circle cx="360" cy="480" r="478" fill="var(--panel)" />
          <circle cx="360" cy="480" r="470" fill="url(#surface)" />
        </svg>
      </g>
      <g className="flyby" fill="var(--ink)">
        <text x="0" y="0">
          · · · +
        </text>
      </g>
    </svg>
  );
});
