import { t } from './language';

export const role =
  location.pathname === '/studio'
    ? 'host'
    : location.pathname === '/guest'
      ? 'guest'
      : 'viewer';
export const host = role === 'host',
  viewer = role === 'viewer';
export const names = {
  get host() {
    return t('Ведущий', 'Host');
  },
  get guest() {
    return t('Гость', 'Guest');
  },
  get viewer() {
    return t('Зритель', 'Viewer');
  },
};
