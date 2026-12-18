import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import './notice.css';

export type InlineNoticeTone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'error';

export type InlineNoticeProps = ComponentPropsWithoutRef<'div'> & {
  title?: ReactNode;
  tone?: InlineNoticeTone;
};

export function InlineNotice({
  title,
  tone = 'neutral',
  className = '',
  children,
  ...props
}: InlineNoticeProps) {
  return (
    <div
      className={('sl-inline-notice ' + className).trim()}
      data-tone={tone}
      {...props}
    >
      {title != null && <strong className="sl-notice-title">{title}</strong>}
      <div className="sl-notice-content">{children}</div>
    </div>
  );
}
