import { createRoot } from 'react-dom/client';
import { useState, useEffect } from 'react';
import {
  AccessLost,
  host,
  viewer,
  role,
  names,
  post,
  request,
  listen,
  type Config,
  type Desk,
  type Run,
} from './api';
import { t, changeLanguage, useLanguage } from './language';
import { DevicePanel } from './DevicePanel';
import { Tile } from './Stage';
import { useCall } from './useCall';
import { Chat } from './Chat';
import { Mixer } from './Mixer';
import { Program } from './Program';
import './station.css';

document.documentElement.style.setProperty('--mint', __SITE__.accent);
document.title = __SITE__.title;
const watchURL = location.origin + '/watch';
function phaseName(phase: Run['phase']) {
  return {
    idle: t('В ожидании', 'Waiting'),
    starting: t('Подготовка эфира', 'Starting'),
    live: t('В эфире', 'Live'),
    stopping: t('Остановка', 'Stopping'),
    ended: t('Завершён', 'Ended'),
    failed: t('Сигнал потерян', 'Signal lost'),
  }[phase];
}
export function App() {
  useLanguage();
  const [config, setConfig] = useState<Config>();
  const [run, setRun] = useState<Run>({ phase: 'idle' });
  const [desk, setDesk] = useState<Desk>();
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [invitation, setInvitation] = useState('');
  const [copied, setCopied] = useState('');
  const call = useCall(desk?.call, setError, !!config && !config.access);
  const live = run.phase === 'live';
  const active = live || run.phase === 'starting';
  const allowed = !!config && (host ? config.authorized : config.access);
  const login = !!config && !allowed && (host || viewer);
  async function configure() {
    const cfg = await request<Config>('/api/config');
    if (cfg.room !== __SITE__.room)
      throw new Error(
        t(
          'Конфигурации сайта и API различаются.',
          'Site and API profiles differ.'
        )
      );
    setConfig(cfg);
  }
  useEffect(() => {
    void configure().catch((e) => setError(e.message));
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);
  useEffect(() => {
    if (!allowed) return;
    const unsubscribe = listen<Run>(
      'broadcast',
      (next) => {
        setRun(next);
        setOffline(false);
      },
      () => setOffline(true)
    );
    let stopped = false;
    let timer: number;
    async function poll() {
      try {
        const info = await request<Desk>('/api/desk');
        if (!stopped)
          setDesk((old) =>
            old && old.mix.revision > info.mix.revision ? old : info
          );
      } catch (e) {
        if (!stopped && e instanceof AccessLost) {
          setDesk(undefined);
          setConfig(
            (old) => old && { ...old, authorized: false, access: false }
          );
          setRun({ phase: 'idle' });
          setError(e.message);
        }
        if (!stopped) setOffline(true);
      }
      if (!stopped) timer = window.setTimeout(poll, viewer ? 3000 : 1000);
    }
    void poll();
    function close() {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
    }
    window.addEventListener('pagehide', close);
    return () => {
      close();
      window.removeEventListener('pagehide', close);
    };
  }, [allowed]);
  async function execute(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t('Ошибка связи', 'Connection error')
      );
    } finally {
      setBusy(false);
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied(''), 2400);
    } catch {
      window.prompt(t('Скопируйте ссылку', 'Copy link'), text);
    }
  }
  async function invite() {
    const { code } = await post<{ code: string }>('/api/studio/invite');
    const url = location.origin + '/guest#' + code;
    setInvitation(url);
    await copy(url);
  }
  async function join() {
    await call.join();
    if (!host) await configure();
  }
  async function start() {
    if (!call.joined) await join();
    await post('/api/studio/start');
  }
  async function closeCall() {
    await post('/api/studio/close');
    setInvitation('');
    call.leave();
  }
  async function record() {
    setDesk(
      await post<Desk>('/api/studio/' + run.runId + '/record', {
        start: desk?.record !== 'writing',
      })
    );
  }
  const heading = host
    ? t('Студия', 'Studio')
    : viewer
      ? t('Прямой эфир', 'Live stream')
      : t('Звонок с ведущим', 'Studio call');
  const placeholder = viewer
    ? run.phase === 'ended'
      ? t('Эфир завершён', 'Broadcast ended')
      : t('Ждём ведущего', 'Waiting for the host')
    : t('Проверьте камеру и звук', 'Check camera and audio');
  const prompt = host
    ? t('Ключ студии', 'Studio key')
    : t('Ключ просмотра', 'Viewer key');
  return (
    <main>
      <header>
        <div className="brand">
          <i className="planet" />
          {__SITE__.title}
        </div>
        <div className="tools">
          <span className="tag">{__SITE__.tag}</span>
          <button className="plain" onClick={changeLanguage}>
            {t('EN', 'RU')}
          </button>
        </div>
      </header>
      <div className="heading">
        <div>
          <div className="eyebrow">{names[role]}</div>
          <h1>{heading}</h1>
        </div>
        {host && allowed ? (
          <a href="/watch" target="_blank" rel="noopener">
            {t('Открыть как зритель ↗', 'Open viewer ↗')}
          </a>
        ) : (
          location.pathname === '/' && (
            <a href="/studio">{t('Войти в студию →', 'Studio →')}</a>
          )
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!config ? (
        error ? (
          <button onClick={() => execute(configure)}>
            {t('Повторить', 'Retry')}
          </button>
        ) : (
          t('Подключение…', 'Connecting…')
        )
      ) : login ? (
        <section className="login">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const key = new FormData(e.currentTarget).get('key');
              void execute(async () => {
                await post('/api/login', { key, viewer });
                await configure();
              });
            }}
          >
            <input
              name="key"
              placeholder={prompt}
              aria-label={prompt}
              type="password"
              required
            />
            <button disabled={busy} className="primary">
              {t('Войти', 'Enter')}
            </button>
          </form>
        </section>
      ) : (
        <div className="layout">
          <section>
            <div className="screen">
              {viewer && live && run.runId ? (
                <Program key={run.runId} run={run.runId} />
              ) : call.sources.length ? (
                call.sources.map((s) => (
                  <Tile
                    key={s.id}
                    source={s}
                    local={s.id === role}
                    muted={muted}
                  />
                ))
              ) : (
                <div className="placeholder">
                  <div className="orbit">
                    <i />
                  </div>
                  <h2>{placeholder}</h2>
                  <p>
                    {viewer
                      ? t(
                          'Видео появится автоматически',
                          'Playback starts automatically'
                        )
                      : t(
                          'Предпросмотр виден только вам',
                          'Preview is private'
                        )}
                  </p>
                </div>
              )}
              <div className="status">
                <span data-phase={run.phase}>
                  {offline
                    ? t('Переподключение', 'Reconnecting')
                    : phaseName(run.phase)}
                </span>
                {live && desk && (
                  <span>
                    {t('Зрителей', 'Viewers')} · {desk.viewers}
                  </span>
                )}
              </div>
            </div>
            {run.phase === 'failed' && (
              <p role="alert">
                {t(
                  'Проверьте подключение воркера и входящий сигнал.',
                  'Check the renderer and incoming media.'
                )}
              </p>
            )}
            {!viewer && (
              <>
                <DevicePanel
                  stream={call.local}
                  selection={call.selection}
                  busy={busy}
                  change={(kind, id) => execute(() => call.change(kind, id))}
                />
                <div className="controls">
                  {!call.local ? (
                    <>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => execute(() => call.acquire('both'))}
                      >
                        {t('Включить камеру и звук', 'Enable camera and audio')}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => execute(() => call.acquire('audio'))}
                      >
                        {t('Только звук', 'Audio only')}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => execute(() => call.acquire('video'))}
                      >
                        {t('Только камера', 'Camera only')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => execute(call.toggleMic)}
                      >
                        {call.local.getAudioTracks().length > 0 && call.mic
                          ? t('Выключить микрофон', 'Mute microphone')
                          : t('Включить микрофон', 'Unmute microphone')}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => execute(call.toggleCamera)}
                      >
                        {call.camera
                          ? t('Выключить камеру', 'Disable camera')
                          : t('Включить камеру', 'Enable camera')}
                      </button>
                      {!call.joined && (
                        <button disabled={busy} onClick={() => execute(join)}>
                          {t('Войти в звонок', 'Join call')}
                        </button>
                      )}
                      <button disabled={busy} onClick={call.leave}>
                        {call.joined
                          ? t('Выйти из звонка', 'Leave call')
                          : t('Отключить устройства', 'Release devices')}
                      </button>
                    </>
                  )}
                  {call.sources.some((s) => s.id !== role) && (
                    <button onClick={() => setMuted(!muted)}>
                      {muted
                        ? t('Слышать собеседника', 'Unmute partner')
                        : t('Заглушить у себя', 'Mute partner locally')}
                    </button>
                  )}
                  {host &&
                    (active ? (
                      <button
                        className="danger"
                        disabled={busy}
                        onClick={() =>
                          execute(async () => {
                            await post('/api/studio/' + run.runId + '/stop');
                          })
                        }
                      >
                        {t('Завершить эфир', 'End broadcast')}
                      </button>
                    ) : (
                      <button
                        className="primary"
                        disabled={
                          busy || !call.local || run.phase === 'stopping'
                        }
                        onClick={() => execute(start)}
                      >
                        {t('Начать эфир', 'Go live')}
                      </button>
                    ))}
                </div>
                <p className="hint">
                  {active
                    ? t(
                        'Звонок выходит в эфир. Выход из звонка отключает только ваши устройства.',
                        'The call is on air. Leaving disconnects your devices only.'
                      )
                    : t(
                        'Звонок слышат только участники. Ведущий запускает эфир отдельно.',
                        'Only participants hear the call until the host goes live.'
                      )}
                </p>
                {host && (
                  <>
                    <div className="links">
                      <button disabled={busy} onClick={() => execute(invite)}>
                        {invitation && copied === invitation
                          ? t('Приглашение скопировано', 'Invite copied')
                          : t('Пригласить гостя', 'Invite guest')}
                      </button>
                      <button onClick={() => copy(watchURL)}>
                        {copied === watchURL
                          ? t('Ссылка скопирована', 'Copied')
                          : t('Ссылка для зрителей', 'Viewer link')}
                      </button>
                      {!active && (invitation || call.joined) && (
                        <button
                          disabled={busy}
                          onClick={() => execute(closeCall)}
                        >
                          {t('Завершить звонок', 'End call')}
                        </button>
                      )}
                      {live && (
                        <button
                          disabled={busy || desk?.record === 'saving'}
                          onClick={() => execute(record)}
                        >
                          {desk?.record === 'writing'
                            ? t('● Остановить запись', '● Stop recording')
                            : t('Записать эфир', 'Record broadcast')}
                        </button>
                      )}
                      {desk?.record === 'saved' && (
                        <a href="/api/studio/file" download>
                          {t('Скачать запись ↓', 'Download recording ↓')}
                        </a>
                      )}
                    </div>
                    {desk?.record === 'saving' && (
                      <p>{t('Сохраняем запись…', 'Saving recording…')}</p>
                    )}
                    {desk?.record === 'failed' && (
                      <p role="alert">
                        {t(
                          'Запись не сохранена. Проверьте диск сервера.',
                          'Recording failed. Check server storage.'
                        )}
                      </p>
                    )}
                    {invitation && (
                      <p className="hint">
                        {t(
                          'Одноразовая ссылка на 10 минут. ',
                          'One-time link, valid for 10 minutes. '
                        )}
                        <button
                          className="plain"
                          onClick={() => copy(invitation)}
                        >
                          {t('Скопировать ещё раз', 'Copy again')}
                        </button>
                      </p>
                    )}
                    {desk && (
                      <Mixer
                        desk={desk}
                        config={config}
                        busy={busy}
                        live={live}
                        update={(mix) =>
                          execute(async () =>
                            setDesk(await post<Desk>('/api/studio/mix', mix))
                          )
                        }
                      />
                    )}
                  </>
                )}
                {live && run.runId && (
                  <>
                    <h2 className="monitor">
                      {t('Выход в эфир · без звука', 'Program monitor · muted')}
                    </h2>
                    <div className="screen">
                      <Program key={run.runId} run={run.runId} />
                    </div>
                  </>
                )}
              </>
            )}
          </section>
          {__CHAT__ && allowed && <Chat joined={call.joined} />}
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
