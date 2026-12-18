import { useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import './fields.css';

type ControlMessages = {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  containerClassName?: string;
};

function useControlIds(id?: string) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  return {
    controlId,
    hintId: controlId + '-hint',
    errorId: controlId + '-error',
  };
}

function joinIds(...ids: Array<string | undefined>) {
  const value = ids.filter(Boolean).join(' ');
  return value || undefined;
}

function ControlLayout({
  id,
  label,
  hint,
  error,
  hintId,
  errorId,
  className,
  children,
}: ControlMessages & {
  id: string;
  hintId: string;
  errorId: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={('sl-field ' + (className ?? '')).trim()}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint != null && (
        <div id={hintId} className="sl-hint">
          {hint}
        </div>
      )}
      {error != null && (
        <div id={errorId} className="sl-field-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export type FieldProps = ComponentPropsWithoutRef<'input'> & ControlMessages;

export function Field({
  id,
  label,
  hint,
  error,
  containerClassName,
  className,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}: FieldProps) {
  const ids = useControlIds(id);
  return (
    <ControlLayout
      id={ids.controlId}
      label={label}
      hint={hint}
      error={error}
      hintId={ids.hintId}
      errorId={ids.errorId}
      className={containerClassName}
    >
      <input
        id={ids.controlId}
        className={className}
        aria-describedby={joinIds(
          describedBy,
          hint != null ? ids.hintId : undefined,
          error != null ? ids.errorId : undefined
        )}
        aria-invalid={invalid ?? (error != null ? true : undefined)}
        {...props}
      />
    </ControlLayout>
  );
}

export type SelectControlProps = ComponentPropsWithoutRef<'select'> &
  ControlMessages;

export function SelectControl({
  id,
  label,
  hint,
  error,
  containerClassName,
  className,
  children,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}: SelectControlProps) {
  const ids = useControlIds(id);
  return (
    <ControlLayout
      id={ids.controlId}
      label={label}
      hint={hint}
      error={error}
      hintId={ids.hintId}
      errorId={ids.errorId}
      className={containerClassName}
    >
      <select
        id={ids.controlId}
        className={className}
        aria-describedby={joinIds(
          describedBy,
          hint != null ? ids.hintId : undefined,
          error != null ? ids.errorId : undefined
        )}
        aria-invalid={invalid ?? (error != null ? true : undefined)}
        {...props}
      >
        {children}
      </select>
    </ControlLayout>
  );
}
