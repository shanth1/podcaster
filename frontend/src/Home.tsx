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
  const currentPhase = offline ? undefined : run?.phase;
  const phase =
    currentPhase === 'preparing' || currentPhase === 'ready'
      ? 'idle'
      : currentPhase;
  const locked = config && !config.access;
  const mix = !offline && config?.authorized ? desk?.mix : undefined;
  const levels = mix && Object.values(mix.levels);
  const count = levels?.filter((value) => value > 0).length;
  const recording = !!mix && desk?.record === 'writing';
  const names = {
    station: t('Эфир', 'Channel'),
    studio: t('Рубка', 'Bridge'),
    radio: t('Радио', 'Radio'),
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
          ? t('Ведущий и гость', 'Host & guest')
          : t('Микс ', 'Mix ') + count + '/' + levels?.length,
      indicators: recording ? (
        <span className="recording">
          <Indicator state="active" label="REC" />
        </span>
      ) : count !== undefined ? (
        <SegmentMeter
          max={levels?.length ?? 1}
          value={count}
          segments={levels?.length ?? 1}
          label={t('Каналы в миксе', 'Channels in mix')}
        />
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
        {t('Подкасты пока недоступны', 'Podcasts are currently unavailable')}
      </div>
      <div className="readout" id="selection" data-signal={selected}>
        <div aria-live="polite" aria-atomic="true">
          <h2>{names[selected]}</h2>
          <p>{entry.detail}</p>
        </div>
        {selected === 'studio' ? (
          <div className="role-links">
            <ActionLink href={data.studio.href}>
              {data.studio.action}
            </ActionLink>
            <ActionLink href="/guest" variant="secondary">
              {t('Войти гостем', 'Enter as guest')}
            </ActionLink>
          </div>
        ) : entry.href ? (
          <ActionLink href={entry.href}>{entry.action} ↗</ActionLink>
        ) : (
          <Action disabled>{entry.action}</Action>
        )}
      </div>
    </main>
  );
}
