import { t } from '../language';
import type { Display } from '../signaliki/SignalField';
import { Live, Episode } from './Audience';
import { Radio } from './Radio';
import { Studio } from './Studio';
import { Ship } from './Ships';
import type { Project } from './projects';

export function ProjectView({
  project,
  ...display
}: Display & { project: Project }) {
  switch (project) {
    case 'radio':
      return <Radio {...display} />;
    case 'studio':
      return <Studio {...display} />;
    case 'station':
      return <Live {...display} />;
    case 'podcasts':
      return <Episode />;
    case 'arcade':
      return (
        <>
          <div className="wreck" aria-hidden="true">
            <Ship project="arcade" />
          </div>
          <div className="console">
            <div className="sl-meta">{t('Лаунж · Сбой', 'Lounge · Fault')}</div>
            <h1 tabIndex={-1}>
              {t('Игровая зона закрыта', 'Games room closed')}
            </h1>
            <p>
              {t(
                'Модуль не отвечает. Пока идёт ремонт, можно заглянуть в эфир или выбрать подкаст.',
                'The module is offline for repairs. Catch the live show or pick a podcast in the meantime.'
              )}
            </p>
            <a className="sl-action" href="#station">
              {t('Перейти в эфир', 'Watch live')} ↗
            </a>
            <a className="plain" href="#podcasts">
              {t('Открыть подкасты', 'Browse podcasts')} ↗
            </a>
          </div>
        </>
      );
  }
}
