import { lazy, useEffect } from 'react';
import { host, names, post, role, viewer } from './api';
import { Chat } from './Chat';
import { Program } from './Program';
import { t } from './language';
import { Action, ActionLink } from './signaliki/controls';
import { SignalField, type Display } from './signaliki/graphics';
import { Indicator } from './signaliki/indicators';
import { phaseName, useStation } from './useStation';
import './room.css';

const Call = lazy(() => import('./Call'));

export default function Room(display: Display) {
  const station = useStation();
  const {
    config,
    configure,
    run,
    desk,
    allowed,
    offline,
    error,
    busy,
    execute,
  } = station;
  const phase = run?.phase;
  const live = phase === 'live';
  const heading = viewer
    ? t('Прямой эфир', 'Live stream')
    : t('Рубка', 'Bridge');
  const prompt = host
    ? t('Ключ студии', 'Studio key')
    : t('Ключ просмотра', 'Viewer key');
  const login = !allowed && (host || viewer);
  useEffect(() => {
    document.title = heading + ' · ' + names[role] + ' · ' + __SITE__.title;
  }, [heading]);
  return (
    <>
      <div className="room-title">
        <div>
          <div className="sl-meta">
            <span>{__SITE__.title}</span> / {names[role]}
          </div>
          <h1>{heading}</h1>
        </div>
        {allowed && (
          <div className="status" role="status">
            <span data-phase={offline ? 'unknown' : phase}>
              <Indicator
                state={
                  offline || !phase
                    ? 'unknown'
                    : live
                      ? 'active'
                      : phase === 'failed'
                        ? 'fault'
                        : 'idle'
                }
                label={
                  offline
                    ? t('Переподключение', 'Reconnecting')
                    : phaseName(
                        viewer && (phase === 'preparing' || phase === 'ready')
                          ? 'idle'
                          : phase
                      )
                }
              />
            </span>
            {live && !offline && desk && (
              <span className="sl-meta">
                {t('Зрителей', 'Viewers')} · {desk.viewers}
              </span>
            )}
            {host && (
              <ActionLink
                href="/watch"
                target="_blank"
                rel="noopener"
                variant="quiet"
              >
                {t('Открыть как зритель ↗', 'Open viewer ↗')}
              </ActionLink>
            )}
          </div>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!config ? (
        error ? (
          <Action disabled={busy} onClick={() => execute(configure)}>
            {t('Повторить', 'Retry')}
          </Action>
        ) : (
          <p role="status">{t('Подключение…', 'Connecting…')}</p>
        )
      ) : login ? (
        <div className="entry">
          <div className="entry-art">
            <SignalField
              {...display}
              shape={host ? 'wave' : 'planet'}
              level={0.65}
            />
          </div>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const key = new FormData(e.currentTarget).get('key');
              void execute(async () => {
                await post('/api/login', { key, viewer });
                await configure();
              });
            }}
          >
            <label>
              {prompt}
              <input
                name="key"
                placeholder={prompt}
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <Action type="submit" disabled={busy}>
              {busy ? t('Проверяем…', 'Checking…') : t('Войти', 'Enter')}
            </Action>
            {host && (
              <ActionLink href="/guest" variant="secondary">
                {t('Войти гостем по коду', 'Join as guest with a code')}
              </ActionLink>
            )}
          </form>
        </div>
      ) : viewer ? (
        <div className="workspace">
          <section className="stack">
            <div className="screen">
              {live && run?.runId ? (
                <Program key={run.runId} run={run.runId} />
              ) : (
                <SignalField shape="planet" {...display} />
              )}
            </div>
            {!live && (
              <h2>
                {offline || !phase
                  ? t('Проверяем состояние эфира', 'Checking stream status')
                  : phase === 'ended'
                    ? t('Эфир завершён', 'Broadcast ended')
                    : phase === 'idle' ||
                        phase === 'preparing' ||
                        phase === 'ready'
                      ? t('Эфир ещё не начался', 'Waiting for the host')
                      : phaseName(phase)}
              </h2>
            )}
            {(phase === 'idle' ||
              phase === 'preparing' ||
              phase === 'ready') && (
              <p>
                {t(
                  'Видео появится автоматически',
                  'Playback starts automatically'
                )}
              </p>
            )}
          </section>
          {__CHAT__ &&
            (phase === 'starting' || phase === 'live') &&
            run?.runId && <Chat key={run.runId} run={run.runId} joined={false} />}
        </div>
      ) : (
        <Call station={station} config={config} display={display} />
      )}
    </>
  );
}
