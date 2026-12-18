import { lazy, useEffect } from 'react';
import { host, names, role, viewer } from './roles';
import { Chat } from './Chat';
import { Program } from './Program';
import { t } from './language';
import { Action, ActionLink, Field } from './signaliki/controls';
import { SplitLayout, MediaFrame } from './signaliki/surface';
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
  const chat = __CHAT__ && (phase === 'starting' || live) && run?.runId;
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
          <div className="status">
            <span role="status" data-phase={offline ? 'unknown' : phase}>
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
      {error && (!config || allowed || station.ended) && (
        <p role="alert">{error}</p>
      )}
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
          {host && (
            <div className="entry-art">
              <SignalField {...display} shape="wave" level={0.65} />
            </div>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const key = new FormData(e.currentTarget).get('key');
              void execute(async () => {
                await station.login(key);
              });
            }}
          >
            <Field
              label={prompt}
              error={error || undefined}
              name="key"
              placeholder={prompt}
              type="password"
              autoComplete="current-password"
              required
            />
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
        <SplitLayout
          className="workspace"
          hasAside={!!chat}
          main={
            <section className="stack">
              <MediaFrame
                className="screen"
                frame={
                  live && run?.runId ? (
                    <Program key={run.runId} run={run.runId} />
                  ) : (
                    <SignalField shape="planet" {...display} />
                  )
                }
              />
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
          }
          aside={chat && <Chat key={chat} run={chat} />}
        />
      ) : (
        <Call
          key={host ? 'host' : config.guest?.id}
          station={station}
          config={config}
          display={display}
        />
      )}
    </>
  );
}
