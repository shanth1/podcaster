import type { ReactNode } from 'react';
import '../theme.css';
import './shell.css';

export function Surface({
  theme,
  motion,
  children,
  className = '',
}: {
  theme: 'dark' | 'light';
  motion: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={('sl ' + className).trim()}
      data-theme={theme}
      data-motion={motion ? 'on' : 'off'}
    >
      {children}
    </div>
  );
}
