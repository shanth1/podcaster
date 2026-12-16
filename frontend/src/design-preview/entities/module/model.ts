import { t } from '../../shared/i18n';

import type { Module } from '../../../signaliki/station';
export { modules, type Module } from '../../../signaliki/station';
export type Project = Module | 'podcasts';

export function projectNames() {
  return {
    station: t('Эфир', 'Channel'),
    radio: t('Радио', 'Radio'),
    studio: t('Рубка', 'Bridge'),
    podcasts: t('Подкасты', 'Podcasts'),
    arcade: t('Лаунж', 'Lounge'),
  };
}
