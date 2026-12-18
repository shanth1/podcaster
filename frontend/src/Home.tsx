import { useState } from 'react';
import { Icon } from './signaliki/icons';
import { t } from './language';
import { Station, modules, type Selection } from './signaliki/station';
import { Indicator } from './signaliki/indicators';
import { Action, ActionLink } from './signaliki/controls';
import { phaseName, useStation } from './useStation';

export function Home() {
  const [choice, select] = useState<Selection>(() => {
    const initial = new URLSearchParams(location.search).get('module');
    if (initial === 'contact') return initial;
    return modules.find((id) => id === initial) ?? 'station';
  });
  const [list, setList] = useState(false);
  const { config, run, offline, desk, error, configure, execute, busy } =
    useStation(true);
  const contact = !!(config?.bot || config?.channel);
  const selected = choice === 'contact' && !contact ? 'station' : choice;
  const phase = offline ? undefined : run?.phase;
  const locked = config && !config.access;
  const mix = !offline && config?.authorized ? desk?.mix : undefined;
  const guests =
    mix &&
    new Set(
      mix.sources
        .map((source) => source.owner)
        .filter((owner) => owner !== 'host')
    ).size;
  const recording = !!mix && desk?.record === 'writing';
  const names = {
    contact: t('Связь', 'Contact'),
    station: t('Эфир', 'Channel'),
    studio: t('Рубка', 'Bridge'),
    radio: t('Радио', 'Radio'),
    arcade: t('Лаунж', 'Lounge'),
  };
  const data = {
    contact: {
      state: 'idle',
      status: 'Telegram',
      detail: config?.bot
        ? config.feedback
          ? t(
              'В боте можно включить уведомления об эфирах и написать нам.',
              'Turn on live alerts or send us a message in the bot.'
            )
          : t(
              'В боте можно включить уведомления о начале эфира.',
              'Turn on live alerts in the bot.'
            )
        : t('Анонсы эфиров в Telegram.', 'Stream announcements on Telegram.'),
    },
    station: {
      state: locked
        ? 'idle'
        : !phase
          ? 'unknown'
          : phase === 'live'
            ? 'active'
            : 'idle',
      status: locked ? t('По ключу', 'Key required') : phaseName(phase),
      detail: locked
        ? t(
            'Введите ключ просмотра или откройте приглашение.',
            'Enter a viewer key or open your invitation.'
          )
        : __CHAT__
          ? t('Прямой эфир и общий чат', 'Live stream and chat')
          : t('Прямой эфир', 'Live stream'),
      href: '/watch',
      action: t('Смотреть', 'Watch'),
    },
    studio: {
      guests,
      recording,
      state: recording || guests ? 'active' : 'idle',
      status:
        guests === undefined
          ? t('Вход по коду', 'Guest code')
          : t('Гостей · ', 'Guests · ') + guests,
      indicators: recording ? (
        <span className="recording">
          <Indicator state="active" label="REC" />
        </span>
      ) : undefined,
      detail: t(
        'Гостю нужен код из 8 цифр или ссылка.',
        'Guests need an 8-digit code or a link.'
      ),
      href: '/studio',
      action: t('Войти ведущим', 'Enter as host'),
    },
    radio: {
      state: 'idle',
      status: t('Демо', 'Demo'),
      detail: t(
        'Одна волна для двоих. Макет без связи.',
        'One wave for two. Demo without a connection.'
      ),
      href: '/radio',
      action: t('Открыть демо', 'Open demo'),
    },
    arcade: {
      state: 'fault',
      status: t('Недоступно', 'Unavailable'),
      detail: t(
        'Игровая зона пока закрыта.',
        'The games room is currently closed.'
      ),
      href: undefined,
      action: t('Недоступно', 'Unavailable'),
    },
  } as const;
  const entry = data[selected];
  return (
    <main className="map-view">
      <div className="map-bar">
        <h1>{t('Выберите отсек', 'Select a module')}</h1>
        <Action variant="quiet" onClick={() => setList(!list)}>
          <Icon name={list ? 'map' : 'list'} />
          {list ? t('Станция', 'Station') : t('Список', 'List')}
        </Action>
      </div>
      {error && (
        <div role="alert">
          {error}{' '}
          <Action
            variant="quiet"
            disabled={busy}
            onClick={() => execute(configure)}
          >
            {t('Повторить', 'Retry')}
          </Action>
        </div>
      )}
      <Station
        contact={contact}
        names={names}
        selected={selected}
        select={select}
        data={data}
        list={list}
      />
      <div className="unavailable sl-meta">
        {t('Подкасты пока недоступны', 'Podcasts are currently unavailable')}
      </div>
      <div className="readout" id="selection" data-signal={selected}>
        <div aria-live="polite" aria-atomic="true">
          <h2>{names[selected]}</h2>
          <p>{entry.detail}</p>
        </div>
        {selected === 'contact' ? (
          <div className="module-links">
            {config?.bot && (
              <ActionLink
                href={config.bot}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('Открыть бота', 'Open bot')} <Icon name="open" />
              </ActionLink>
            )}
            {config?.channel && (
              <ActionLink
                href={config.channel}
                target="_blank"
                rel="noopener noreferrer"
                variant={config.bot ? 'secondary' : undefined}
              >
                {t('Канал', 'Channel')} <Icon name="open" />
              </ActionLink>
            )}
          </div>
        ) : selected === 'studio' ? (
          <div className="module-links">
            <ActionLink href={data.studio.href}>
              {data.studio.action}
            </ActionLink>
            <ActionLink href="/guest" variant="secondary">
              {t('Войти гостем', 'Enter as guest')}
            </ActionLink>
          </div>
        ) : 'href' in entry && entry.href ? (
          <ActionLink href={entry.href}>
            {entry.action} <Icon name="open" />
          </ActionLink>
        ) : (
          <Action disabled>{data.arcade.action}</Action>
        )}
      </div>
    </main>
  );
}
