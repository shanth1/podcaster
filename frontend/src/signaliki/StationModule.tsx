import type { CSSProperties, ReactNode } from 'react';
import './module.css';

const marks = { idle: '○', active: '●', update: '+', fault: '!', unknown: '?' };
export type ModuleState = keyof typeof marks;
export type Point = { x: number; y: number };

type Props = {
  name: string;
  signal: string;
  state: ModuleState;
  status: string;
  selected: boolean;
  onSelect: () => void;
  position?: Point;
  children: ReactNode;
  detail?: ReactNode;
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
  detail,
}: Props) {
  const style: CSSProperties | undefined = position && {
    left: position.x + '%',
    top: position.y + '%',
  };
  return (
    <button
      type="button"
      className="sl-module"
      style={style}
      data-signal={signal}
      data-state={state}
      data-docked={!!position}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="sl-hull" aria-hidden="true">
        {children}
      </span>
      <span className="sl-caption">
        <strong>{name}</strong>
        <span className="sl-meta">
          <b aria-hidden="true">{marks[state]}</b> {status}
        </span>
        {detail}
      </span>
    </button>
  );
}

// The board and its links share percentage coordinates regardless of aspect ratio.
export function Dock({
  from,
  to,
  flowing,
}: {
  from: Point;
  to: Point;
  flowing: boolean;
}) {
  const path = `M${from.x} ${from.y} L${to.x} ${to.y}`;
  return (
    <g className="sl-dock">
      <path d={path} strokeWidth="7" stroke="var(--line)" />
      <path d={path} strokeWidth="5" stroke="var(--bg)" />
      <path
        d={path}
        strokeWidth="2"
        strokeDasharray="1 5"
        stroke="var(--edge)"
      />
      {flowing && (
        <path
          className="sl-packet"
          d={path}
          strokeWidth="2"
          stroke="var(--ink)"
          strokeDasharray="9 180"
        />
      )}
    </g>
  );
}
