import { createRoot } from 'react-dom/client';
import { useState, useEffect, useRef, useEffectEvent } from 'react';
import { role, post, listen, type Run, type Ticket } from './api';
import { Session, emptyStage, preview, release, type Source } from './media';
import { recordProgram } from './recording';
import { Tile } from './Stage';
import { Chat } from './Chat';
import './station.css';

const phaseName = {
  idle: 'В ожидании',
  starting: 'Подключение',
  live: 'В эфире',
  stopping: 'Остановка',
  ended: 'Завершён',
  failed: 'Сигнал потерян',
};
const host = role === 'host',
  viewer = role === 'viewer';
const guestCode = location.hash.slice(1);
const watchURL = location.origin + '/watch';

export function App() {
  const [authorized, setAuthorized] = useState(!host);
  const [loaded, setLoaded] = useState(!host);
  const [run, setRun] = useState<Run>({ phase: 'idle' });
  const [offline, setOffline] = useState(false);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [stage, setStage] = useState(emptyStage);
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(viewer);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const [invitation, setInvitation] = useState('');
  const [copied, setCopied] = useState('');
  const [recording, setRecording] = useState(false);
  const [download, setDownload] = useState('');
  const stageEl = useRef<HTMLDivElement>(null);
  const session = useRef<Session | null>(null);
  const stopRecording = useRef<(() => void) | null>(null);
  const devices = useRef<MediaStream | null>(null);
  const invite = useRef(guestCode);
  const live = run.phase === 'live';
  const active = live || run.phase === 'starting';
  const sources: Source[] = [...stage.sources];
  if (local && role !== 'viewer') sources.unshift({ id: role, stream: local });

  function stopCapture() {
    stopRecording.current?.();
    stopRecording.current = null;
    setRecording(false);
  }
  function leave() {
    stopCapture();
    session.current?.close();
    session.current = null;
    setStage(emptyStage);
    setJoined(false);
    setInvitation('');
    release(devices.current);
    devices.current = null;
    setLocal(null);
  }

  async function connect(ticket: Ticket, stream?: MediaStream) {
    const current: Session = new Session(ticket.runId, setStage, () => {
      if (session.current !== current) return;
      leave();
      setError('Связь с медиасервером прервалась.');
    });
    session.current = current;
    try {
      await current.connect(ticket, stream);
      if (session.current === current) setJoined(true);
    } catch {
      if (session.current === current) leave();
      throw new Error(
        'Нет соединения с LiveKit. Проверьте доступность медиасервера.'
      );
    }
  }

  async function enterViewer() {
    if (session.current) return;
    const ticket = await post<Ticket>('/api/viewer');
    await connect(ticket);
  }

  const closeOnExit = useEffectEvent(leave);
  const autoJoin = useEffectEvent(enterViewer);

  useEffect(() => {
    if (host) {
      fetch('/api/config', { signal: AbortSignal.timeout(6000) })
        .then((r) => {
          if (!r.ok) throw new Error();
          return r.json();
        })
        .then((cfg) => setAuthorized(cfg.authorized))
        .catch(() => setError('Нет связи со студией.'))
        .finally(() => setLoaded(true));
    }
    let entering = false;
    const unsubscribe = listen<Run>(
      'broadcast',
      (next) => {
        setOffline(false);
        setRun(next);
        const current = session.current;
        const ended = ['ended', 'failed', 'stopping', 'idle'].includes(
          next.phase
        );
        if (current && (current.runId !== next.runId || ended)) closeOnExit();
        if (ended) {
          setInvitation('');
        }
        if (viewer && next.phase === 'live' && !session.current && !entering) {
          entering = true;
          setError('');
          autoJoin()
            .catch((e) => setError(e.message))
            .finally(() => {
              entering = false;
            });
        }
      },
      () => setOffline(true)
    );
    const exit = () => {
      unsubscribe();
      closeOnExit();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener('pageshow', restore);
    window.addEventListener('pagehide', exit);
    return () => {
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('pagehide', exit);
      exit();
    };
  }, []);

  useEffect(
    () => () => {
      if (download) URL.revokeObjectURL(download);
    },
    [download]
  );

  async function execute(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка подключения');
    } finally {
      setBusy(false);
    }
  }

  async function acquire(audioOnly: boolean) {
    const stream = await preview(audioOnly);
    devices.current = stream;
    setLocal(stream);
    setMic(true);
    setCamera(!audioOnly);
    for (const t of stream.getTracks())
      t.onended = () => {
        setError('Устройство отключено. Подключитесь повторно.');
        leave();
      };
  }

  async function publish() {
    if (!local) return;
    const ticket = host
      ? await post<Ticket>(
          active ? '/api/studio/' + run.runId + '/resume' : '/api/studio/start'
        )
      : await post<Ticket>('/api/guest', { code: invite.current });
    if (!host) {
      invite.current = '';
      history.replaceState(null, '', '/guest');
    }
    try {
      await connect(ticket, local);
    } catch (e) {
      if (host)
        await post('/api/studio/' + ticket.runId + '/stop').catch(() => {});
      throw e;
    }
  }

  async function stop() {
    await post('/api/studio/' + run.runId + '/stop');
    leave();
    setError('');
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(''), 2500);
    } catch {
      window.prompt('Скопируйте ссылку', value);
    }
  }
  async function inviteGuest() {
    const { code } = await post<{ code: string }>(
      '/api/studio/' + run.runId + '/invite'
    );
    const url = location.origin + '/guest#' + code;
    setInvitation(url);
    await copy(url);
  }
  function toggleRecording() {
    if (recording) {
      stopCapture();
      return;
    }
    setDownload('');
    setError('');
    try {
      stopRecording.current = recordProgram(stageEl.current!, (url) => {
        setDownload(url);
        setRecording(false);
        if (!url) setError('Не удалось сохранить запись.');
      });
      setRecording(true);
    } catch {
      setError('Запись недоступна в этом браузере. Попробуйте Chrome.');
    }
  }

  const status = offline ? 'Переподключение' : phaseName[run.phase];
  return (
    <main>
      <header>
        <a className="brand" href={host ? '/studio' : '/watch'}>
          <svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="12" fill="currentColor" />
            <ellipse
              cx="20"
              cy="20"
              rx="20"
              ry="6"
              transform="rotate(-30 20 20)"
              stroke="#0d1115"
              strokeWidth="5"
              fill="none"
            />
            <ellipse
              cx="20"
              cy="20"
              rx="20"
              ry="6"
              transform="rotate(-30 20 20)"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
            />
          </svg>
          Podcaster
        </a>
        <span className="tag">STATION / 01</span>
      </header>
      <div className="heading">
        <div>
          <div className="eyebrow">
            {host ? 'Ведущий' : viewer ? 'Зритель' : 'Приглашённый гость'}
          </div>
          <h1>
            {host ? 'Студия' : viewer ? 'Прямой эфир' : 'Подключение к эфиру'}
          </h1>
        </div>
        {host && authorized ? (
          <a href="/watch" target="_blank" rel="noopener">
            Открыть как зритель ↗
          </a>
        ) : (
          location.pathname === '/' && <a href="/studio">Войти в студию →</a>
        )}
      </div>
      {!authorized ? (
        <section className="login">
          {loaded ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const key = new FormData(e.currentTarget).get('key');
                void execute(async () => {
                  await post('/api/login', { key });
                  setAuthorized(true);
                });
              }}
            >
              <input
                name="key"
                placeholder="Ключ студии"
                type="password"
                required
              />
              <button disabled={busy} className="primary">
                Войти
              </button>
            </form>
          ) : (
            'Подключение…'
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      ) : (
        <div className="layout">
          <section>
            <div className="screen" ref={stageEl}>
              {sources.map((s) => (
                <Tile
                  key={s.id}
                  source={s}
                  local={s.id === role}
                  muted={muted}
                />
              ))}
              {!sources.length && (
                <div className="placeholder">
                  <div className="orbit">
                    <i />
                  </div>
                  <h2>
                    {viewer
                      ? live
                        ? 'Получаем сигнал…'
                        : run.phase === 'ended'
                          ? 'Эфир завершён'
                          : 'Ждём ведущего'
                      : host && active
                        ? 'Студия в эфире'
                        : 'Проверьте камеру и звук'}
                  </h2>
                  <p>
                    {viewer
                      ? 'Здесь появится видео ведущего'
                      : host
                        ? 'Предпросмотр виден только вам'
                        : 'После подключения вас увидят и услышат зрители'}
                  </p>
                </div>
              )}
              <div className="status">
                <span data-phase={run.phase}>{status}</span>
                {joined && <span>Зрителей · {stage.viewers}</span>}
              </div>
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="controls">
              {!viewer && !local && (
                <>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => execute(() => acquire(false))}
                  >
                    Включить камеру и звук
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => execute(() => acquire(true))}
                  >
                    Только звук
                  </button>
                </>
              )}
              {local && (
                <>
                  <button
                    aria-pressed={mic}
                    onClick={() => {
                      local.getAudioTracks().forEach((t) => (t.enabled = !mic));
                      setMic(!mic);
                    }}
                  >
                    {mic ? 'Выключить микрофон' : 'Включить микрофон'}
                  </button>
                  {!!local.getVideoTracks().length && (
                    <button
                      aria-pressed={camera}
                      onClick={() => {
                        local
                          .getVideoTracks()
                          .forEach((t) => (t.enabled = !camera));
                        setCamera(!camera);
                      }}
                    >
                      {camera ? 'Скрыть видео' : 'Показать видео'}
                    </button>
                  )}
                  {!joined && (
                    <button
                      className="primary"
                      disabled={
                        busy || (!host && !live) || run.phase === 'stopping'
                      }
                      onClick={() => execute(publish)}
                    >
                      {host
                        ? active
                          ? 'Вернуться в эфир'
                          : 'Начать эфир'
                        : 'Войти в эфир'}
                    </button>
                  )}
                  {(!joined || !host) && (
                    <button disabled={busy} onClick={leave}>
                      {joined ? 'Выйти' : 'Отключить устройства'}
                    </button>
                  )}
                </>
              )}
              {host && active && (
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => execute(stop)}
                >
                  Завершить эфир
                </button>
              )}
              {viewer && live && !joined && error && (
                <button onClick={() => execute(enterViewer)} disabled={busy}>
                  Переподключиться
                </button>
              )}
              {joined && (viewer || stage.sources.length > 0) && (
                <button
                  className={muted ? 'primary' : ''}
                  onClick={() => setMuted(!muted)}
                >
                  {muted ? 'Включить звук' : 'Выключить звук'}
                </button>
              )}
            </div>
            {host && (
              <div className="links">
                <button onClick={() => copy(watchURL)}>
                  {copied === watchURL
                    ? 'Ссылка скопирована'
                    : 'Ссылка для зрителей'}
                </button>
                {live && joined && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => execute(inviteGuest)}
                    >
                      {invitation && copied === invitation
                        ? 'Приглашение скопировано'
                        : 'Пригласить гостя'}
                    </button>
                    <button onClick={toggleRecording}>
                      {recording ? '● Остановить запись' : 'Записать эфир'}
                    </button>
                  </>
                )}
                {download && (
                  <a href={download} download="podcaster">
                    Скачать запись ↓
                  </a>
                )}
              </div>
            )}
            {invitation && (
              <p className="hint">
                Приглашение на 10 минут для одного гостя. Новая ссылка заменит
                предыдущую.{' '}
                <button className="plain" onClick={() => copy(invitation)}>
                  Скопировать ещё раз
                </button>
              </p>
            )}
            {host && joined && (
              <p className="hint">
                {recording
                  ? 'Идёт запись в память этой вкладки. Остановите запись и скачайте файл до выхода.'
                  : 'Оставьте эту вкладку открытой. Запись сохраняется в браузере ведущего.'}
              </p>
            )}
            {host && active && !joined && !busy && (
              <p className="hint">
                Возврат в эфир заменит текущее подключение ведущего.
              </p>
            )}
          </section>
          <Chat joined={joined} />
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
