import { host } from './roles';
import { useEffect, useReducer, useRef, useState, useEffectEvent } from 'react';
import { guestHeaders, post, type Participant, type Ticket } from './api';
import {
  Session,
  emptyStage,
  release,
  type EndReason,
  type Source,
} from './media';
import { openInput, inputName, type Input, type Selection } from './devices';
import { t } from './language';
import { initialLifecycle, reduceLifecycle } from './lifecycle';

class Cancelled extends Error {}
type SourceState = { active: boolean; owned: boolean; joined: boolean };
const noSource: SourceState = { active: false, owned: false, joined: false };

export function useCall(
  callID: string | undefined,
  error: (message: string) => void,
  membership: Participant | undefined
) {
  const [selection, setSelection] = useState<Selection>({
    audio: '',
    video: '',
  });
  const [lifecycle, dispatch] = useReducer(reduceLifecycle, initialLifecycle);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const display = useRef<MediaStream | null>(null);
  const [stage, setStage] = useState(emptyStage);
  const mic = !!local?.getAudioTracks()[0]?.enabled;
  const camera = !!local?.getVideoTracks()[0]?.enabled;
  const [busy, setBusy] = useState(false);
  const [sourceState, setSourceState] = useState<SourceState>(noSource);
  const generation = useRef(0);
  const pendingTracks = useRef(new Set<MediaStreamTrack>());
  const pendingOperation = useRef(false);
  const devices = useRef<MediaStream | null>(null);
  const session = useRef<Session | null>(null);
  const sourceClient = useRef(crypto.randomUUID());
  const sourceOwned = useRef(false);
  const sourceJoined = useRef(false);
  const previousMember = useRef(membership?.id);
  const identity = host ? 'host' : membership?.identity || 'local';
  const sources: Source[] = [...stage.sources];
  if (local)
    sources.unshift({
      id: identity,
      role: host ? 'host' : 'guest',
      stream: local,
      local: true,
      micMuted: !mic,
      cameraMuted: !camera,
      quality: 'unknown',
    });

  if (screen)
    sources.splice(1, 0, {
      id: identity + '/screen',
      screen: true,
      role: host ? 'host' : 'guest',
      local: true,
      stream: screen,
      micMuted: true,
      cameraMuted: false,
      quality: 'unknown',
    });

  const headers = guestHeaders(membership?.id, callID);
  function sourcePath() {
    return host ? '/api/studio/source' : '/api/guest/source';
  }

  function releaseSource(pagehide = false) {
    if (!sourceOwned.current) return;
    sourceOwned.current = false;
    sourceJoined.current = false;
    setSourceState(noSource);
    const body = { client: sourceClient.current, release: true };
    if (pagehide) {
      navigator.sendBeacon(
        sourcePath(),
        new Blob([JSON.stringify(body)], { type: 'application/json' })
      );
    } else {
      return post(sourcePath(), body, headers).catch(() => {});
    }
  }

  function cleanup(reason?: EndReason) {
    generation.current++;
    pendingOperation.current = false;
    for (const track of pendingTracks.current) track.stop();
    pendingTracks.current.clear();
    setBusy(false);
    sourceJoined.current = false;
    release(display.current);
    display.current = null;
    setScreen(null);
    session.current?.close();
    session.current = null;
    setStage(emptyStage);
    release(devices.current);
    devices.current = null;
    setLocal(null);
    releaseSource();
    sourceClient.current = crypto.randomUUID();
    dispatch(reason ? { type: 'ended', reason } : { type: 'left' });
  }

  function leave() {
    cleanup();
  }

  const exit = useEffectEvent(cleanup);
  const syncSource = useEffectEvent(async () => {
    if (!host && !membership) return;
    const epoch = generation.current;
    const owned = sourceOwned.current;
    const client = sourceClient.current;
    try {
      const next = await post<SourceState>(
        sourcePath(),
        {
          client: sourceClient.current,
          claim: owned,
          joined: sourceJoined.current,
        },
        headers
      );
      if (
        epoch !== generation.current ||
        owned !== sourceOwned.current ||
        client !== sourceClient.current
      ) {
        if (next.owned && client !== sourceClient.current)
          void post(sourcePath(), { client, release: true }, headers).catch(
            () => {}
          );
        return;
      }
      const lost = sourceOwned.current && !next.owned;
      sourceOwned.current = next.owned;
      setSourceState(next);
      if (lost) exit('publisher_transferred');
    } catch {
      // A temporary status outage must not stop an active publisher.
    }
  });

  useEffect(() => {
    if (!host && !membership) return;
    let stopped = false;
    let timer: number;
    const poll = async () => {
      await syncSource();
      if (!stopped) timer = window.setTimeout(poll, 3000);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [membership]);

  const pagehide = useEffectEvent(() => {
    releaseSource(true);
    cleanup();
  });
  useEffect(() => {
    const close = () => pagehide();
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, []);

  useEffect(() => {
    const previous = previousMember.current;
    previousMember.current = membership?.id;
    if (!host && previous && previous !== membership?.id) {
      exit('access_revoked');
      return;
    }
    if (session.current && callID && session.current.call !== callID)
      exit('call_closed');
  }, [callID, membership]);

  async function claimSource(epoch: number, force = false) {
    const client = sourceClient.current;
    const next = await post<SourceState>(
      sourcePath(),
      {
        client: sourceClient.current,
        claim: true,
        force,
        joined: sourceJoined.current,
      },
      headers
    );
    if (epoch !== generation.current) {
      if (next.owned)
        void post(sourcePath(), { client, release: true }, headers).catch(
          () => {}
        );
      throw new Cancelled();
    }
    sourceOwned.current = next.owned;
    setSourceState(next);
    if (!next.owned)
      throw new Error(
        t(
          'Устройства уже используются в другой вкладке. Можно продолжить здесь как пульт или явно передать источник.',
          'Devices are already used in another tab. Continue as a control panel or explicitly transfer the source.'
        )
      );
  }

  async function acquire(mode: 'audio' | 'video' | 'both') {
    if (!host && !membership) return;
    if (host && lifecycle.phase === 'ended') dispatch({ type: 'left' });
    const epoch = generation.current;
    const tracks: MediaStreamTrack[] = [];
    const failures: string[] = [];
    try {
      await claimSource(epoch);
      for (const kind of ['audio', 'video'] as const) {
        if (mode !== 'both' && kind !== mode) continue;
        try {
          const track = await openInput(kind, selection[kind]);
          tracks.push(track);
          pendingTracks.current.add(track);
        } catch (cause) {
          failures.push((cause as Error).message);
        }
        if (epoch !== generation.current) {
          tracks.forEach((track) => track.stop());
          return;
        }
      }
      if (tracks.length) {
        attach(new MediaStream(tracks));
      } else {
        // A delayed renewal from this attempt must not own the next one.
        const released = releaseSource();
        sourceClient.current = crypto.randomUUID();
        await released;
        if (epoch !== generation.current) return;
      }
      if (failures.length) error(failures.join(' '));
    } catch (cause) {
      if (epoch === generation.current && !(cause instanceof Cancelled))
        throw cause;
    } finally {
      for (const track of tracks) pendingTracks.current.delete(track);
    }
  }

  function attach(stream: MediaStream) {
    devices.current = stream;
    setLocal(stream);
    for (const track of stream.getTracks())
      track.onended = () => {
        if (devices.current !== stream) return;
        void session.current?.unpublish(track).catch(() => {});
        const left = stream
          .getTracks()
          .filter((item) => item.readyState === 'live');
        if (left.length || display.current) attach(new MediaStream(left));
        else leave();
        error(
          inputName(track.kind as Input) +
            t(
              ' отключён. Выберите доступный вход.',
              ' disconnected. Select another input.'
            )
        );
      };
  }

  async function change(kind: Input, id: string, add = false) {
    const epoch = generation.current;
    const old = local?.getTracks().find((track) => track.kind === kind);
    if (local && (old || add)) {
      const track = await openInput(kind, id);
      pendingTracks.current.add(track);
      try {
        if (devices.current !== local || epoch !== generation.current) {
          track.stop();
          return;
        }
        if (kind === 'audio') track.enabled = !old || mic;
        if (old) await session.current?.replace(old, track);
        else await session.current?.publish(track);
        if (devices.current !== local || epoch !== generation.current) {
          track.stop();
          return;
        }
        attach(
          new MediaStream([
            ...local.getTracks().filter((item) => item !== old),
            track,
          ])
        );
        old?.stop();
      } catch (cause) {
        track.stop();
        throw cause;
      } finally {
        pendingTracks.current.delete(track);
      }
    }
    if (epoch === generation.current)
      setSelection((previous) => ({ ...previous, [kind]: id }));
  }

  async function join() {
    if (!local || session.current || (!host && !membership) || busy) return;
    const epoch = generation.current;
    dispatch({ type: 'joining' });
    try {
      await claimSource(epoch);
      const ticket = host
        ? await post<Ticket>('/api/studio/join', {
            client: sourceClient.current,
          })
        : await post<Ticket>(
            '/api/guest/join',
            { client: sourceClient.current },
            headers
          );
      if (epoch !== generation.current) return;
      const current = new Session(ticket.call, {
        update: (stage) => {
          if (epoch === generation.current) setStage(stage);
        },
        connection: (phase) => {
          if (epoch === generation.current) dispatch({ type: phase });
        },
        ended: (reason) => {
          if (session.current === current) cleanup(reason);
        },
      });
      session.current = current;
      try {
        await current.connect(ticket, local);
      } catch (cause) {
        if (session.current !== current || epoch !== generation.current) return;
        current.close();
        session.current = null;
        setStage(emptyStage);
        throw cause;
      }
      if (session.current !== current || epoch !== generation.current) return;
      sourceJoined.current = true;
      void claimSource(epoch).catch(() => {});
    } catch (cause) {
      if (cause instanceof Cancelled || epoch !== generation.current) return;
      if (!session.current) dispatch({ type: 'left' });
      throw cause;
    }
  }

  // Publication, replacement and capture share one device owner. Leaving can
  // always cancel it, including while a permission dialog is still open.
  async function runDevice(task: () => Promise<void>) {
    if (pendingOperation.current || (!host && !membership)) return;
    const epoch = generation.current;
    pendingOperation.current = true;
    setBusy(true);
    error('');
    try {
      await task();
    } catch (cause) {
      if (epoch === generation.current && !(cause instanceof Cancelled))
        error(
          cause instanceof Error
            ? cause.message
            : t('Ошибка связи', 'Connection error')
        );
    } finally {
      if (epoch === generation.current) {
        pendingOperation.current = false;
        setBusy(false);
      }
    }
  }

  async function toggleMic() {
    const track = local?.getAudioTracks()[0];
    if (!track) {
      return change('audio', selection.audio, true);
    }
    await session.current?.setMuted(track, mic);
    if (devices.current !== local || !local) return;
    track.enabled = !mic;
    attach(new MediaStream(local.getTracks()));
  }

  async function toggleCamera() {
    if (!local) return;
    const old = local.getVideoTracks()[0];
    if (!old) return change('video', selection.video, true);
    await session.current?.unpublish(old);
    old.stop();
    if (devices.current === local) {
      if (local.getAudioTracks().length || display.current)
        attach(new MediaStream(local.getAudioTracks()));
      else leave();
    }
  }

  async function stopScreen(stream: MediaStream) {
    if (display.current !== stream) return;
    display.current = null;
    setScreen(null);
    const track = stream.getVideoTracks()[0];
    track.onended = null;
    release(stream);
    await session.current?.unpublish(track);
  }

  async function toggleScreen() {
    if (display.current) return stopScreen(display.current);
    const current = session.current;
    if (!current || lifecycle.phase !== 'connected' || !sourceOwned.current)
      return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { max: 1920 },
          height: { max: 1080 },
          frameRate: { max: 15 },
        },
        audio: false,
      });
    } catch {
      throw new Error(
        t(
          'Экран не выбран. Повторите и разрешите показ окна или вкладки.',
          'No screen selected. Try again and allow sharing a window or tab.'
        )
      );
    }
    const track = stream.getVideoTracks()[0];
    if (current !== session.current || !track || track.readyState !== 'live') {
      release(stream);
      return;
    }
    display.current = stream;
    track.onended = () => void stopScreen(stream).catch(() => {});
    try {
      await current.shareScreen(track);
      if (
        current !== session.current ||
        display.current !== stream ||
        track.readyState !== 'live'
      ) {
        release(stream);
        await current.unpublish(track);
        return;
      }
      setScreen(stream);
    } catch {
      await stopScreen(stream).catch(() => {});
      throw new Error(
        t(
          'Не удалось передать экран. Попробуйте ещё раз.',
          'Could not share the screen. Try again.'
        )
      );
    }
  }

  async function takeOver() {
    const epoch = generation.current;
    await claimSource(epoch, true);
  }

  return {
    local,
    selection,
    change: (kind: Input, id: string) => runDevice(() => change(kind, id)),
    joined:
      lifecycle.phase === 'connected' || lifecycle.phase === 'reconnecting',
    phase: lifecycle.phase,
    endReason: lifecycle.reason,
    resetEnded: () => dispatch({ type: 'left' }),
    membership,
    sources,
    identity,
    acquire: (mode: 'audio' | 'video' | 'both') =>
      runDevice(() => acquire(mode)),
    join: () => runDevice(join),
    leave,
    mic,
    camera,
    canShare: typeof navigator.mediaDevices?.getDisplayMedia === 'function',
    sharingScreen: !!screen,
    toggleScreen: () => runDevice(toggleScreen),
    toggleMic: () => runDevice(toggleMic),
    toggleCamera: () => runDevice(toggleCamera),
    busy,
    takeOver: () => runDevice(takeOver),
    sourceActive: sourceState.active,
    sourceJoined: sourceState.joined,
    sourceBusy: sourceState.active && !sourceState.owned,
  };
}
