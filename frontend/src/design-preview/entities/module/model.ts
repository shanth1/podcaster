import { t } from '../../shared/i18n';

export const modules = ['station', 'radio', 'studio', 'arcade'] as const;
export type Module = (typeof modules)[number];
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
