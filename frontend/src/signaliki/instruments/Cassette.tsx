import './instruments.css';
function Reel({ x, fill }: { x: number; fill: number }) {
  return (
    <g transform={`translate(${x} 145)`}>
      <circle
        r={Math.sqrt(33 * 33 + fill * 2400)}
        fill="var(--night)"
        stroke="#545963"
        strokeWidth="2"
      />
      <circle r="31" fill="var(--paper)" />
      <circle
        r="23"
        stroke="var(--night)"
        strokeWidth="10"
        strokeDasharray="13 11.09"
        className="spindle"
      />
      <circle r="14" fill="var(--night)" />
      <circle r="7" fill="var(--edge)" />
    </g>
  );
}

export function Cassette({
  progress,
  playing,
  title,
}: {
  progress: number;
  playing: boolean;
  title: string;
}) {
  const position = Math.min(1, Math.max(0, progress));
  return (
    <svg
      viewBox="0 0 480 300"
      className="sl-tape"
      data-playing={playing}
      aria-hidden="true"
      fill="var(--night)"
    >
      <rect
        x="3"
        y="3"
        width="474"
        height="294"
        rx="20"
        stroke="var(--ink)"
        strokeWidth="3"
      />
      <rect
        x="14"
        y="14"
        width="452"
        height="216"
        rx="18"
        fill="var(--paper)"
      />
      <rect x="32" y="32" width="36" height="36" rx="4" />
      <text x="50" y="58" fontSize="24" fill="var(--paper)" textAnchor="middle">
        A
      </text>
      <text x="88" y="56" fontSize="23" fontWeight="bold">
        {title}
      </text>
      <path d="M88 66H442" stroke="var(--night)" />
      <path
        d="M14 88H466v45H14zM14 139H466v22H14zM14 167H466v12H14zM14 185H466v6H14z"
        fill="var(--accent)"
      />
      <rect
        x="77"
        y="79"
        width="326"
        height="132"
        rx="65"
        fill="#303541"
        stroke="var(--night)"
        strokeWidth="6"
      />
      <rect
        x="165"
        y="123"
        width="150"
        height="44"
        rx="8"
        fill="var(--paper)"
      />
      <path
        d="M202 135H278"
        stroke="var(--night)"
        strokeDasharray="2 6"
        strokeWidth="12"
      />
      <Reel x={144} fill={1 - position} />
      <Reel x={336} fill={position} />
      <path d="M78 295l16-55h292l16 55" stroke="var(--edge)" strokeWidth="2" />
      {[120, 170, 310, 360].map((x) => (
        <circle
          key={x}
          cx={x}
          cy="272"
          r="9"
          stroke="var(--edge)"
          strokeWidth="3"
        />
      ))}
      <path
        d="M207 262H273"
        stroke="var(--edge)"
        strokeDasharray="2 4"
        strokeWidth="20"
      />
      {[24, 456].map((x) => (
        <g key={x} transform={`translate(${x} 272)`}>
          <circle r="9" fill="var(--edge)" />
          <path d="M-5 0H5M0-5V5" stroke="var(--night)" strokeWidth="2" />
        </g>
      ))}
    </svg>
  );
}
