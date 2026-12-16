import { useState } from 'react';
import { t } from './language';
import { Station, modules, type Module } from './signaliki/station';
import { Indicator, SegmentMeter } from './signaliki/indicators';
import { Action, ActionLink } from './signaliki/controls';
import { phaseName, useStation } from './useStation';

export function Home() {
  const [selected, select] = useState<Module>(() => {
    const initial = new URLSearchParams(location.search).get('module');
    return modules.find((id) => id === initial) ?? 'station';
  });
  const [list, setList] = useState(false);
  const { config, run, offline, desk, error, configure, execute, busy } =
    useStation(true);
  const phase = offline ? undefined : run?.phase;
  const locked = config && !config.access;
  const mix = !offline && config?.authorized ? desk?.mix : undefined;
  const levels = mix && [mix.host, mix.guest];
  const count = levels?.filter((value) => value > 0).length;
  const recording = !!mix && desk?.record === 'writing';
  const names = {
    station: t('Эфир', 'Channel'),
    studio: t('Рубка', 'Bridge'),
    radio: t('Связь', 'Call'),
    arcade: t('Лаунж', 'Lounge'),
  };
  const data = {
    station: {
      state: locked
        ? 'idle'
        : !phase
          ? 'unknown'
          : phase === 'live'
            ? 'active'
            : phase === 'failed'
              ? 'fault'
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
      levels,
      recording,
      state: recording ? 'active' : 'idle',
      status:
        count === undefined
          ? t('Ведущий', 'Host')
          : t('Микс ', 'Mix ') + count + '/2',
      indicators: recording ? (
        <span className="recording">
          <Indicator state="active" label="REC" />
        </span>
      ) : count !== undefined ? (
        <SegmentMeter
          max={2}
          value={count}
          segments={2}
          label={t('Каналы в миксе', 'Channels in mix')}
        />
      ) : undefined,
      detail: t(
        'Звонок, сцены, микшер и записи',
        'Call, scenes, mixer and recordings'
      ),
      href: '/studio',
      action: t('Открыть пульт', 'Open controls'),
    },
    radio: {
      state: 'idle',
      status: t('Гость', 'Guest'),
      detail: t(
        'Звонок с ведущим по коду из восьми цифр',
        'Join the host with an eight-digit code'
      ),
      href: '/guest',
      action: t('Открыть связь', 'Open call'),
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
          {list ? t('⊹ Станция', '⊹ Station') : t('☰ Список', '☰ List')}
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
        names={names}
        selected={selected}
        select={select}
        data={data}
        list={list}
      />
      <div className="unavailable sl-meta">
        {t('Пока недоступны', 'Unavailable')} · {t('Радио', 'Radio')} /{' '}
        {t('Подкасты', 'Podcasts')}
      </div>
      <div className="readout" id="selection" data-signal={selected}>
        <div aria-live="polite" aria-atomic="true">
          <h2>{names[selected]}</h2>
          <p>{entry.detail}</p>
        </div>
        {entry.href ? (
          <ActionLink href={entry.href}>{entry.action} ↗</ActionLink>
        ) : (
          <Action disabled>{entry.action}</Action>
        )}
      </div>
    </main>
  );
}
