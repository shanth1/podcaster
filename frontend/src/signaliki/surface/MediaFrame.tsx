import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import './media.css';

export type MediaFrameProps = Omit<
  ComponentPropsWithoutRef<'figure'>,
  'children'
> & {
  fill?: boolean;
  frame: ReactNode;
  footer?: ReactNode;
  overlay?: ReactNode;
};

export function MediaFrame({
  fill = false,
  frame,
  footer,
  overlay,
  className = '',
  ...props
}: MediaFrameProps) {
  return (
    <figure
      data-fill={fill}
      className={('sl-media-frame ' + className).trim()}
      {...props}
    >
      <div className="sl-media-stage">
        <div className="sl-media-frame-slot">{frame}</div>
        {overlay != null && <div className="sl-media-overlay">{overlay}</div>}
      </div>
      {footer != null && <figcaption>{footer}</figcaption>}
    </figure>
  );
}
