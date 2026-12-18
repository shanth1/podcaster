import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import './layout.css';

export type LayoutGap = 'xs' | 'sm' | 'md' | 'lg';

export type StackProps = ComponentPropsWithoutRef<'div'> & {
  gap?: LayoutGap;
};

export function Stack({ gap = 'md', className = '', ...props }: StackProps) {
  return (
    <div
      className={('sl-stack ' + className).trim()}
      data-gap={gap}
      {...props}
    />
  );
}

export type ClusterProps = ComponentPropsWithoutRef<'div'> & {
  gap?: LayoutGap;
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end' | 'between';
  wrap?: boolean;
};

export function Cluster({
  gap = 'sm',
  align = 'center',
  justify = 'start',
  wrap = true,
  className = '',
  ...props
}: ClusterProps) {
  return (
    <div
      className={('sl-cluster ' + className).trim()}
      data-gap={gap}
      data-align={align}
      data-justify={justify}
      data-wrap={wrap}
      {...props}
    />
  );
}

export type SplitLayoutProps = Omit<
  ComponentPropsWithoutRef<'div'>,
  'children'
> & {
  fill?: boolean;
  main: ReactNode;
  aside?: ReactNode;
  hasAside: boolean;
  compact?: 'main' | 'aside' | 'both';
  gap?: LayoutGap;
};

export function SplitLayout({
  fill = false,
  main,
  aside,
  hasAside,
  compact = 'both',
  gap = 'lg',
  className = '',
  ...props
}: SplitLayoutProps) {
  return (
    <div
      className={('sl-split-layout ' + className).trim()}
      data-fill={fill}
      data-aside={hasAside}
      data-compact={hasAside ? compact : 'main'}
      data-gap={gap}
      {...props}
    >
      <div className="sl-split-main">{main}</div>
      {hasAside && <aside className="sl-split-aside">{aside}</aside>}
    </div>
  );
}
