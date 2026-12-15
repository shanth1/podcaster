import type { ReactNode } from 'react';
import { Indicator, type IndicatorState } from '../indicators';
import './module.css';

type Point = { x: number; y: number };
type Berth = Point & { above?: boolean };
export type Layout<T extends string> = {
  width: number;
  height: number;
  slots: Record<T, Berth>;
  hub: Point;
};

type Props = {
  name: string;
  signal: string;
  state: IndicatorState;
  status: string;
  selected: boolean;
  onSelect: () => void;
  position?: Berth & { width: number; height: number };
  children: ReactNode;
  indicators?: ReactNode;
  controls?: string;
};

export function StationModule({
  name,
  signal,
  state,
  status,
  selected,
  onSelect,
  position,
  children,
  indicators,
  controls,
}: Props) {
  const style = position && {
    left: (position.x / position.width) * 100 + '%',
    top: (position.y / position.height) * 100 + '%',
    width: (200 / position.width) * 100 + '%',
  };
  return (
    <button
      type="button"
      className="sl-module"
      style={style}
      data-signal={signal}
      data-state={state}
      data-docked={!!position}
      data-above={position?.above}
      aria-pressed={selected}
      aria-controls={controls}
      onClick={onSelect}
    >
      <span className="sl-hull" aria-hidden="true">
        {children}
        {position && (
          <svg
            className="sl-target"
            viewBox="-100 -72 200 144"
            fill="none"
            strokeWidth="1.5"
          >
            <path d="M-98-44v-18h18M80-62h18v18M98 44v18H80M-80 62h-18V44" />
            <path
              d="M-74 62h19M55 62h19M-74-62h19M55-62h19"
              strokeDasharray="1 4"
            />
          </svg>
        )}
      </span>
      <span className="sl-caption">
        <strong>{name}</strong>
        <span className="sl-status">
          <Indicator state={state} label={status} />
          {indicators}
        </span>
      </span>
    </button>
  );
}

export function Dock({
  from,
  to,
  state,
}: {
  from: Point;
  to: Point;
  state: IndicatorState;
}) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  const live = state !== 'fault' && state !== 'unknown';
  return (
    <g
      transform={`translate(${from.x} ${from.y}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
      stroke="var(--muted)"
      fill="var(--bg)"
    >
      <rect y="-16" height="32" width={length} />
      <path d={`M0-12h${length}M0 12h${length}M0 7h${length}M0 -7h${length}`} />
      <path d={`M0-6h${length}M0 6h${length}`} strokeDasharray="2 5" />
      <path d={`M0 0h${length}`} stroke="var(--line)" strokeWidth="8" />
      {[length / 2 - 14, length / 2 + 14].map((x) => (
        <g key={x}>
          <rect x={x - 3} y="-20" width="6" height="40" />
          <path d={`M${x}-18v36`} strokeDasharray="1 3" />
        </g>
      ))}
      {live ? (
        <path
          className="sl-packet"
          d={`M0 0h${length}`}
          stroke="var(--ink)"
          strokeWidth="3"
          strokeDasharray="6 3 2 61"
        />
      ) : (
        <path
          transform={`translate(${length / 2} 0)`}
          d="M-5-5L5 5M-5 5L5-5"
          stroke="var(--error)"
          strokeWidth="2"
        />
      )}
    </g>
  );
}
