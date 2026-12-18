import { Icon } from './signaliki/icons';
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
import { AccessPanel, SignIn } from './Access';
import { useAccess } from './useAccess';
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
  const access = useAccess(config?.hostSession);
  const registering = host && config?.passkeys && access.invite;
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
        {allowed && !registering && (
          <div className="status">
            <span role="status" data-phase={offline ? 'unknown' : phase}>
              <Indicator
                state={offline || !phase ? 'unknown' : live ? 'active' : 'idle'}
                label={
                  offline
                    ? t('Переподключение', 'Reconnecting')
                    : phaseName(phase, host)
                }
              />
            </span>
            {live && !offline && desk && (
              <span className="sl-meta">
                {t('Зрителей', 'Viewers')} · {desk.viewers}
              </span>
            )}
            {host && config?.passkeys && <AccessPanel access={access} />}
            {viewer && config?.channel && (
              <ActionLink
                href={config.channel}
                target="_blank"
                rel="noopener noreferrer"
                variant="quiet"
              >
                {t('Анонсы в Telegram', 'Telegram alerts')}
              </ActionLink>
            )}
            {host && (
              <ActionLink
                href="/watch"
                target="_blank"
                rel="noopener"
                variant="quiet"
              >
                {t('Открыть как зритель', 'Open viewer')}
                <Icon name="open" />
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
      ) : login || registering ? (
        <div className="entry">
          {host && (
            <div className="entry-art">
              <SignalField {...display} shape="wave" level={0.65} />
            </div>
          )}
          {host && config.passkeys ? (
            <SignIn access={access} status={error} />
          ) : (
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
          )}
        </div>
      ) : viewer ? (
        <SplitLayout
          className="workspace watch"
          fill
          hasAside={!!chat}
          main={
            <MediaFrame
              fill
              className="screen"
              footer={
                !live
                  ? offline || !phase
                    ? t('Проверяем состояние эфира', 'Checking stream status')
                    : t(
                        'Когда начнётся эфир, видео появится автоматически.',
                        'Playback starts automatically when the stream goes live.'
                      )
                  : undefined
              }
              frame={
                live && run?.runId ? (
                  <Program key={run.runId} run={run.runId} />
                ) : (
                  <SignalField shape="planet" {...display} />
                )
              }
            />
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
