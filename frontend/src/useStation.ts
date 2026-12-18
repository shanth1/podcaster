import { mergeDesk, mergeSharing } from './deskState';
import { host, viewer } from './roles';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  AccessLost,
  guestHeaders,
  post,
  request,
  listen,
  type Config,
  type Desk,
  type Run,
  type Sharing,
  type Mix,
} from './api';
import { t } from './language';

export function phaseName(phase?: Run['phase'], operator = false) {
  if (!phase) return t('Нет данных', 'Unknown');
  if (phase === 'live') return t('В эфире', 'Live');
  const off = t('Нет эфира', 'Off air');
  if (!operator) return off;
  return {
    idle: off,
    preparing: t('Подготовка предпросмотра', 'Preparing preview'),
    ready: t('Предпросмотр готов', 'Preview ready'),
    starting: t('Подготовка эфира', 'Starting'),
    stopping: t('Остановка', 'Stopping'),
    ended: off,
    failed: off,
  }[phase];
}

async function redeem(key: FormDataEntryValue | null) {
  if (!viewer && !host) await post('/api/guest', { code: key });
  else await post('/api/login', { key, viewer });
}

type Operation = 'control' | 'mix' | 'guests' | 'viewers';
export function useStation(home = false) {
  const [config, setConfig] = useState<Config>();
  const [run, setRun] = useState<Run>();
  const [recentFailure, setRecentFailure] = useState<string>();
  const [desk, setDesk] = useState<Desk>();
  const [feedLost, setFeedLost] = useState(false);
  const [deskLost, setDeskLost] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<Operation>>(new Set());
  const [ended, setEnded] = useState<AccessLost['reason']>();
  const pending = useRef(new Set<Operation>());
  const session = useRef(0);
  const generation = useRef(0);
  const allowed =
    !!config &&
    (host ? config.authorized : viewer ? config.access : !!config.guest);
  const pollDesk = allowed && (!home || config.authorized);
  const membership = !host && !viewer ? config?.guest?.id : undefined;
  function invalidate(cause: AccessLost) {
    session.current++;
    generation.current++;
    setDesk(undefined);
    setRun(undefined);
    setRecentFailure(undefined);
    setDeskLost(false);
    setFeedLost(false);
    setConfig(
      (old) =>
        old && { ...old, authorized: false, access: false, guest: undefined }
    );
    if (!host && !viewer) setEnded(cause.reason);
    else setError(cause.message);
  }
  async function configure() {
    let cfg = await request<Config>('/api/config');
    const key = location.hash.slice(1);
    if (
      key &&
      (location.pathname === '/watch' || location.pathname === '/guest')
    ) {
      history.replaceState(null, '', location.pathname);
      if (viewer ? !cfg.access : !cfg.guest) {
        try {
          await redeem(key);
        } catch (e) {
          if (e instanceof Error) setError(e.message);
          setConfig(cfg);
          return;
        }
        cfg = await request<Config>('/api/config');
      }
    }
    if (cfg.room !== __SITE__.room)
      throw new Error(
        t(
          'Конфигурации сайта и API различаются.',
          'Site and API profiles differ.'
        )
      );
    if (cfg.guest) setEnded(undefined);
    setConfig(cfg);
  }
  const openLink = useEffectEvent(() => {
    if (
      !location.hash ||
      (location.pathname !== '/watch' && location.pathname !== '/guest')
    )
      return;
    if (allowed) {
      history.replaceState(null, '', location.pathname);
      return;
    }
    void execute(configure);
  });
  useEffect(() => {
    void configure().catch((e) => setError(e.message));
    const onHashChange = () => openLink();
    window.addEventListener('hashchange', onHashChange);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  useEffect(() => {
    if (!allowed) return;
    let call = config?.call;
    let stopped = false;
    let previous: Run | undefined;
    let dismiss: number | undefined;
    const unsubscribe = listen<Run>(
      'broadcast',
      (next) => {
        if (stopped) return;
        // The first snapshot may describe a failure from hours ago.
        if (
          host &&
          previous &&
          next.phase === 'failed' &&
          (previous.phase !== 'failed' || previous.runId !== next.runId)
        ) {
          clearTimeout(dismiss);
          setRecentFailure(next.failure || 'worker_failed');
          dismiss = window.setTimeout(() => setRecentFailure(undefined), 6500);
        } else if (next.phase !== 'failed' || !previous) {
          setRecentFailure(undefined);
        }
        previous = next;
        setRun(next);
        setFeedLost(false);
      },
      () => {
        previous = undefined;
        setFeedLost(true);
      }
    );
    let timer: number;
    async function poll() {
      const start = generation.current;
      try {
        const info = await request<Desk>(
          '/api/desk',
          undefined,
          guestHeaders(membership, call)
        );
        if (!stopped && start === generation.current) {
          call = info.call;
          if (host && !info.sharing) {
            invalidate(new AccessLost('access_revoked'));
            return;
          }
          setDesk((old) => mergeDesk(old, info));
          setDeskLost(false);
        }
      } catch (e) {
        if (!stopped && e instanceof AccessLost) {
          invalidate(e);
          return;
        }
        if (!stopped) setDeskLost(true);
      }
      if (!stopped) timer = window.setTimeout(poll, viewer ? 3000 : 1000);
    }
    if (pollDesk) void poll();
    function close() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(dismiss);
      unsubscribe();
    }
    window.addEventListener('pagehide', close);
    return () => {
      close();
      window.removeEventListener('pagehide', close);
    };
  }, [allowed, pollDesk, membership, config?.call]);

  async function execute(
    task: () => Promise<void>,
    operation: Operation = 'control'
  ) {
    if (pending.current.has(operation)) return;
    const owner = session.current;
    pending.current.add(operation);
    setBusy(new Set(pending.current));
    setError('');
    try {
      await task();
    } catch (e) {
      if (session.current !== owner) return;
      if (e instanceof AccessLost) {
        invalidate(e);
        return;
      }
      setError(
        e instanceof Error ? e.message : t('Ошибка связи', 'Connection error')
      );
    } finally {
      pending.current.delete(operation);
      setBusy(new Set(pending.current));
    }
  }

  // A poll started before a write must not overwrite its acknowledgement.
  async function updateDesk(path: string, body: object) {
    const owner = session.current;
    const next = await post<Desk>(path, body);
    if (owner !== session.current) return;
    generation.current++;
    setDesk((old) => {
      if (!old || old.call !== next.call) return old;
      // Recording and gain writes can finish in either order. Apply only
      // the fields owned by the command and leave independent controls alone.
      return path === '/api/studio/mix'
        ? mergeDesk(old, {
            ...old,
            mix: next.mix,
            layouts: next.layouts,
            engines: next.engines,
            renderer: next.renderer,
          })
        : { ...old, record: next.record };
    });
  }
  function updateSharing(next: Sharing, owner: number) {
    if (owner !== session.current) return;
    generation.current++;
    setDesk((old) =>
      old && old.call === next.call.id ? mergeSharing(old, next) : old
    );
  }

  type Command =
    | 'invite'
    | 'kick'
    | 'revoke'
    | 'viewers'
    | 'viewers/invite'
    | 'viewers/revoke';
  async function share(command: Command, body: object = {}) {
    const snapshot = desk?.sharing;
    if (!snapshot || deskLost || feedLost) return;
    const owner = session.current;
    const viewerCommand = command.startsWith('viewers');
    const revision = viewerCommand
      ? snapshot.viewers.revision
      : snapshot.call.revision;
    let result: Sharing | undefined;
    await execute(
      async () => {
        try {
          result = await post<Sharing>('/api/studio/' + command, {
            ...body,
            revision,
          });
          updateSharing(result, owner);
        } catch (cause) {
          if (!(cause instanceof AccessLost))
            await request<Sharing>('/api/studio/sharing')
              .then((next) => updateSharing(next, owner))
              .catch(() => {});
          throw cause;
        }
      },
      viewerCommand ? 'viewers' : 'guests'
    );
    return owner === session.current ? result : undefined;
  }

  async function login(key: FormDataEntryValue | null) {
    await redeem(key);
    history.replaceState(null, '', location.pathname);
    await configure();
  }
  async function stopBroadcast(runID: string) {
    await post('/api/studio/' + runID + '/stop');
  }
  async function startBroadcast(empty = false) {
    await post('/api/studio/start', { empty });
  }
  async function prepareBroadcast(empty = false) {
    await post('/api/studio/prepare', { empty });
  }
  async function closeCall() {
    const call = desk?.sharing?.call;
    if (!call) throw new AccessLost('access_revoked');
    await post('/api/studio/close', { id: call.id, revision: call.revision });
    generation.current++;
    setDesk((old) => (old?.call === call.id ? undefined : old));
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
    recentFailure,
    busy: busy.has('control'),
    mixBusy: busy.has('mix'),
    guestsBusy: busy.has('guests'),
    viewersBusy: busy.has('viewers'),
    execute,
    setMix: (mix: Mix) => updateDesk('/api/studio/mix', mix),
    record: (id: string, start: boolean) =>
      updateDesk('/api/studio/' + id + '/record', { start }),
    share,
    ended,
    login,
    stopBroadcast,
    startBroadcast,
    prepareBroadcast,
    closeCall,
  };
}
