import type { ComponentPropsWithoutRef } from 'react';
import { Icon, type IconName } from '../icons';
export type { IconName } from '../icons';
import './icons.css';

export type IconActionProps = ComponentPropsWithoutRef<'button'> & {
  icon: IconName;
  label: string;
};

export function IconAction({
  icon,
  label,
  title = label,
  className = '',
  ...props
}: IconActionProps) {
  return (
    <button
      type="button"
      className={('sl-icon-action ' + className).trim()}
      aria-label={label}
      title={title}
      {...props}
    >
      <Icon name={icon} />
    </button>
  );
}
