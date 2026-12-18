import { Icon } from '../../../signaliki/icons';
import { t } from '../../shared/i18n';
import { ModuleArt } from '../../entities/module';
import { ActionLink } from '../../../signaliki/controls';
import './lounge.css';
export function Lounge() {
  return (
    <>
      <div className="wreck" aria-hidden="true">
        <ModuleArt project="arcade" />
      </div>
      <div className="console">
        <div className="sl-meta">{t('Лаунж · Сбой', 'Lounge · Fault')}</div>
        <h1 tabIndex={-1}>{t('Игровая зона закрыта', 'Games room closed')}</h1>
        <p>
          {t(
            'Модуль не отвечает. Пока идёт ремонт, можно заглянуть в эфир или выбрать подкаст.',
            'The module is offline for repairs. Catch the live show or pick a podcast in the meantime.'
          )}
        </p>
        <ActionLink href="#station">
          {t('Перейти в эфир', 'Watch live')} <Icon name="open" />
        </ActionLink>
        <ActionLink variant="quiet" href="#podcasts">
          {t('Открыть подкасты', 'Browse podcasts')} <Icon name="open" />
        </ActionLink>
      </div>
    </>
  );
}
