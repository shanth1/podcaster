import { useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import './controls.css';

type ActionProps = {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'quiet';
};
const variants = {
  primary: 'sl-action',
  secondary: 'sl-secondary',
  quiet: 'sl-quiet',
};
function classes(variant: NonNullable<ActionProps['variant']>, custom = '') {
  return [variants[variant], custom].join(' ').trim();
}
export function Action({
  variant = 'primary',
  className,
  ...props
}: ActionProps & ComponentPropsWithoutRef<'button'>) {
  return (
    <button type="button" className={classes(variant, className)} {...props} />
  );
}
export function ActionLink({
  variant = 'primary',
  className,
  ...props
}: ActionProps & ComponentPropsWithoutRef<'a'> & { href: string }) {
  return <a className={classes(variant, className)} {...props} />;
}

type Option<T> = { value: T; label: string; lang?: string };
export function Segments<T extends string | number>({
  label,
  value,
  options,
  onChange,
  compact = false,
  disabled = false,
}: {
  label: string;
  value?: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  compact?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="sl-segments"
      data-compact={compact}
    >
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          disabled={disabled}
          lang={o.lang}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type ControlVisibility = 'visible' | 'visually-hidden';

export type RangeControlProps = Pick<
  ComponentPropsWithoutRef<'input'>,
  'onPointerUp' | 'onKeyUp' | 'onBlur' | 'onPointerCancel'
> & {
  label: string;
  value: number;
  min?: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  labelVisibility?: ControlVisibility;
  valueVisibility?: ControlVisibility;
};
export function RangeControl({
  label,
  value,
  min = 0,
  max,
  step = 1,
  disabled,
  onChange,
  format = String,
  labelVisibility = 'visible',
  valueVisibility = 'visible',
  ...events
}: RangeControlProps) {
  const id = useId();
  return (
    <div className="sl-range">
      <label
        htmlFor={id}
        className={
          labelVisibility === 'visually-hidden'
            ? 'sl-visually-hidden'
            : undefined
        }
      >
        {label}
      </label>
      <span
        className={
          valueVisibility === 'visually-hidden'
            ? 'sl-visually-hidden'
            : undefined
        }
      >
        {format(value)}
      </span>
      <input
        id={id}
        {...events}
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={value}
        aria-valuetext={format(value)}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </div>
  );
}

export function DigitField({
  value,
  onChange,
  label,
  length,
  placeholder,
  autoComplete = 'off',
  error,
  hint,
}: {
  value: string;
  onChange: (digits: string) => void;
  label: string;
  length: number;
  placeholder?: string;
  autoComplete?: string;
  error?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="sl-digits">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        autoComplete={autoComplete}
        inputMode="numeric"
        placeholder={placeholder ?? '·'.repeat(length)}
        aria-invalid={!!error}
        aria-describedby={id + '-hint'}
        onChange={(event) =>
          onChange(event.target.value.replace(/\D/g, '').slice(0, length))
        }
      />
      <div id={id + '-hint'} className="sl-hint">
        {error && <span role="alert">{error}</span>} {hint}
      </div>
    </div>
  );
}
