import type { ReactNode } from 'react';
import './module.css';

const marks = { idle: '○', active: '●', update: '+', fault: '!', unknown: '?' };
export type ModuleState = keyof typeof marks;
type Point = { x: number; y: number };
export type Berth = Point & { above?: boolean };
export type Layout<T extends string> = {
  width: number;
  height: number;
  slots: Record<T, Berth>;
  hub: Point;
};

type Props = {
  name: string;
  signal: string;
  state: ModuleState;
  status: string;
  selected: boolean;
  onSelect: () => void;
  href: string;
  position?: Berth & { width: number; height: number };
  children: ReactNode;
};

export function StationModule({
  name,
  signal,
  state,
  status,
  selected,
  onSelect,
  href,
  position,
  children,
}: Props) {
  const style = position && {
    left: (position.x / position.width) * 100 + '%',
    top: (position.y / position.height) * 100 + '%',
    width: (200 / position.width) * 100 + '%',
  };
  return (
    <a
      href={href}
      className="sl-module"
      style={style}
      data-signal={signal}
      data-state={state}
      data-docked={!!position}
      data-above={position?.above}
      aria-current={selected ? 'true' : undefined}
      onFocus={onSelect}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') onSelect();
      }}
    >
      <span className="sl-hull" aria-hidden="true">
        {position && selected && (
          <svg
            className="sl-target"
            viewBox="-100 -72 200 144"
            fill="none"
            strokeWidth="2"
          >
            <path d="M-94-41v-16h16M78-57h16v16M94 41v16H78M-78 57h-16V41" />
            <path
              d="M-71 57h20M51 57h20M-71-57h20M51-57h20"
              strokeDasharray="2 4"
            />
          </svg>
        )}
        {children}
      </span>
      <span className="sl-caption">
        <strong>{name}</strong>
        <span className="sl-meta">
          <b aria-hidden="true">{marks[state]}</b> {status}
        </span>
      </span>
    </a>
  );
}

// Ports are on the horizontal or vertical axis of the central junction.
export function Dock({
  from,
  to,
  state,
}: {
  from: Point;
  to: Point;
  state: ModuleState;
}) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  return (
    <g
      transform={`translate(${from.x} ${from.y}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
    >
      <rect y="-21" width={length} height="42" fill="var(--edge)" />
      <rect y="-15" width={length} height="22" fill="var(--paper)" />
      <path
        d={`M0 -9h${length}M0 13h${length}`}
        strokeWidth="4"
        strokeDasharray="2 7"
      />
      {[length / 2 - 13, length / 2 + 13].map((x) => (
        <rect key={x} x={x} y="-24" width="6" height="48" rx="2" />
      ))}
      {state !== 'fault' && state !== 'unknown' && (
        <path
          className="sl-packet"
          d={`M0 0h${length}`}
          stroke="var(--night)"
          strokeWidth="4"
          strokeDasharray="10 70"
        />
      )}
    </g>
  );
}
