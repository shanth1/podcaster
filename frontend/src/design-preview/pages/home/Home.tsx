import { Icon } from '../../../signaliki/icons';
import { useState } from 'react';
import { t } from '../../shared/i18n';
import { Station } from '../../../signaliki/station';
import { projectNames, type Module } from '../../entities/module';
import type { Status } from '../../entities/broadcast';
import { Action, ActionLink } from '../../../signaliki/controls';
import { Indicator } from '../../../signaliki/indicators';

function directory({ mix, record }: Status, voted: boolean) {
  const guests = mix.length - 1;
  return {
    contact: {
      state: 'idle',
      status: 'Telegram',
      detail: t(
        'В боте можно включить уведомления об эфирах и написать нам.',
        'Turn on live alerts or send us a message in the bot.'
      ),
    },
    station: {
      state: 'active',
      status: t('В эфире', 'Live'),
      indicators: (
        <Indicator
          state={!voted ? 'update' : 'idle'}
          label={!voted ? t('Опрос', 'Poll') : t('Выбрано', 'Voted')}
        />
      ),
      detail: !voted
        ? t(
            'Ночная смена · Выберите тему в эфире',
            'Night shift · Vote for the next topic'
          )
        : t(
            'Ночная смена · Вы выбрали тему',
            'Night shift · You picked a topic'
          ),
      action: t('Смотреть', 'Watch'),
    },
    studio: {
      guests,
      recording: record,
      state: guests ? 'active' : 'idle',
      status: t('Гостей · ', 'Guests · ') + guests,
      indicators: record ? (
        <span className="recording">
          <Indicator state="active" label="REC" />
        </span>
      ) : undefined,
      detail:
        t('Ведущий и гость · ', 'Host and guest · ') +
        (record
          ? t('Идёт запись', 'Recording')
          : t('Без записи', 'Not recording')),
      action: t('Открыть пульт', 'Open controls'),
    },
    radio: {
      state: 'idle',
      status: t('Для двоих', 'For two'),
      detail: t(
        'Настройка по коду из шести цифр',
        'Tune in with a six-digit code'
      ),
      action: t('Настроить', 'Tune in'),
    },
    arcade: {
      state: 'fault',
      status: t('Нет связи', 'Offline'),
      detail: t(
        'Игровая зона закрыта на ремонт',
        'Games room closed for repairs'
      ),
      action: t('О сбое', 'Fault info'),
    },
  } as const;
}

export function Home({
  selected,
  select,
  status,
  voted,
}: {
  selected: Module;
  select: (id: Module) => void;
  status: Status;
  voted: boolean;
}) {
  const [list, setList] = useState(false);
  const data = directory(status, voted);
  const names = { ...projectNames(), contact: t('Связь', 'Contact') };
  const [contact, showContact] = useState(false);
  const current = contact ? 'contact' : selected;
  return (
    <main className="map-view">
      <div className="map-bar">
        <h1 tabIndex={-1}>{t('Выберите отсек', 'Select a module')}</h1>
        <ActionLink className="catalog-link" href="#components" variant="quiet">
          {t('Компоненты', 'Components')}
        </ActionLink>
        <Action variant="quiet" onClick={() => setList(!list)}>
          <Icon name={list ? 'map' : 'list'} />
          {list ? t('Станция', 'Station') : t('Список', 'List')}
        </Action>
      </div>
      <Station
        names={names}
        contact
        selected={current}
        select={(id) => {
          showContact(id === 'contact');
          if (id !== 'contact') select(id);
        }}
        data={data}
        list={list}
      />
      <div className="readout" id="selection" data-signal={current}>
        <div aria-live="polite" aria-atomic="true">
          <h2>{names[current]}</h2>
          <p>{data[current].detail}</p>
        </div>
        {contact ? (
          <div className="module-links">
            <Action disabled>{t('Открыть бота', 'Open bot')}</Action>
            <Action disabled variant="secondary">
              {t('Канал', 'Channel')}
            </Action>
          </div>
        ) : (
          <ActionLink href={'#' + selected}>
            {data[selected].action} <Icon name="open" />
          </ActionLink>
        )}
      </div>
    </main>
  );
}
