import { t } from '../language';
import type { Project } from './Ships';
export const ids: Project[] = [
  'station',
  'radio',
  'studio',
  'podcasts',
  'arcade',
];
export function projectNames() {
  return {
    station: t('Станция', 'Station'),
    radio: t('Радио', 'Radio'),
    studio: t('Студия', 'Studio'),
    podcasts: t('Подкасты', 'Podcasts'),
    arcade: t('Игротека', 'Arcade'),
  };
}

export function projectFromHash(): Project | undefined {
  return ids.find((id) => location.hash === '#' + id);
}
