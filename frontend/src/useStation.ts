import { useEffect, useRef, useState } from 'react';
import {
  AccessLost,
  host,
  viewer,
  post,
  request,
  listen,
  type Config,
  type Desk,
  type Run,
} from './api';
import { t } from './language';

export function phaseName(phase?: Run['phase']) {
  if (!phase) return t('Нет данных', 'Unknown');
  return {
    idle: t('В ожидании', 'Waiting'),
    preparing: t('Подготовка предпросмотра', 'Preparing preview'),
    ready: t('Предпросмотр готов', 'Preview ready'),
    starting: t('Подготовка эфира', 'Starting'),
    live: t('В эфире', 'Live'),
    stopping: t('Остановка', 'Stopping'),
    ended: t('Завершён', 'Ended'),
    failed: t('Сигнал потерян', 'Signal lost'),
  }[phase];
}

export function useStation(home = false) {
  const [config, setConfig] = useState<Config>();
  const [run, setRun] = useState<Run>();
  const [desk, setDesk] = useState<Desk>();
  const [feedLost, setFeedLost] = useState(false);
  const [deskLost, setDeskLost] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const allowed = !!config && (host ? config.authorized : config.access);
  const pollDesk = allowed && (!home || config.authorized);
  async function configure() {
    if (location.pathname === '/watch' && location.hash.length > 1) {
      const key = location.hash.slice(1);
      history.replaceState(null, '', location.pathname);
      try {
        await post('/api/login', { key, viewer: true });
      } catch (e) {
        if (e instanceof Error) setError(e.message);
      }
    }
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
        setFeedLost(false);
      },
      () => setFeedLost(true)
    );
    let stopped = false;
    let timer: number;
    async function poll() {
      const start = generation.current;
      try {
        const info = await request<Desk>('/api/desk');
        if (!stopped && start === generation.current) {
          setDesk(info);
          setDeskLost(false);
        }
      } catch (e) {
        if (!stopped && e instanceof AccessLost) {
          generation.current++;
          setDesk(undefined);
          setConfig(
            (old) => old && { ...old, authorized: false, access: false }
          );
          setRun(undefined);
          setError(e.message);
        }
        if (!stopped) setDeskLost(true);
      }
      if (!stopped) timer = window.setTimeout(poll, viewer ? 3000 : 1000);
    }
    if (pollDesk) void poll();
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
  }, [allowed, pollDesk]);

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

  // A poll started before a write must not overwrite its acknowledgement.
  async function updateDesk(path: string, body: object) {
    const start = generation.current;
    const next = await post<Desk>(path, body);
    if (start !== generation.current) return;
    generation.current++;
    setDesk((old) =>
      old && old.mix.revision > next.mix.revision ? old : next
    );
  }
  return {
    config,
    configure,
    run,
    desk,
    allowed,
    offline: feedLost || (pollDesk && deskLost),
    error,
    setError,
    busy,
    execute,
    updateDesk,
  };
}
