import './indicators.css';

const marks = { idle: '○', active: '●', update: '+', fault: '!', unknown: '?' };
export type IndicatorState = keyof typeof marks;
export type IndicatorTone =
  | 'neutral'
  | 'accent'
  | 'success'
  | 'warning'
  | 'error';

const stateTones: Record<IndicatorState, IndicatorTone> = {
  idle: 'neutral',
  active: 'accent',
  update: 'accent',
  fault: 'error',
  unknown: 'neutral',
};

export function Indicator({
  state,
  label,
  tone,
}: {
  state: IndicatorState;
  label: string;
  tone?: IndicatorTone;
}) {
  return (
    <span
      className="sl-indicator sl-meta"
      data-state={state}
      data-tone={tone ?? stateTones[state]}
    >
      <b aria-hidden="true">{marks[state]}</b>
      {label}
    </span>
  );
}

export function SegmentMeter({
  label,
  value,
  max,
  segments = 12,
}: {
  label: string;
  value: number;
  max: number;
  segments?: number;
}) {
  const clamped = Math.max(0, Math.min(value, max));
  const count = max > 0 ? Math.round((clamped / max) * segments) : 0;
  return (
    <span
      className="sl-meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
    >
      {Array.from({ length: segments }, (_, i) => (
        <i key={i} data-lit={i < count} />
      ))}
    </span>
  );
}
