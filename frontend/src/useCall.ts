import { useEffect, useRef, useState, useEffectEvent } from 'react';
import { role, host, post, type Ticket } from './api';
import { Session, emptyStage, release, type Source } from './media';
import { openInput, inputName, type Input, type Selection } from './devices';
import { t } from './language';

export function useCall(
  callID: string | undefined,
  error: (e: string) => void,
  denied: boolean
) {
  const [selection, setSelection] = useState<Selection>({
    audio: '',
    video: '',
  });
  const generation = useRef(0);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [stage, setStage] = useState(emptyStage);
  const [joined, setJoined] = useState(false);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const devices = useRef<MediaStream | null>(null);
  const session = useRef<Session | null>(null);
  const [pin, setPin] = useState('');
  const sourceClient = useRef(crypto.randomUUID());
  const sourceOwned = useRef(false);
  const sourceJoined = useRef(false);
  const [sourceState, setSourceState] = useState({
    active: false,
    owned: false,
    joined: false,
  });
  const [hasLink, setHasLink] = useState(() => !!location.hash.slice(1));
  const invite = useRef(location.hash.slice(1));
  const sources: Source[] = [...stage.sources];
  if (local && role !== 'viewer') sources.unshift({ id: role, stream: local });
  function releaseHostSource() {
    if (!host || !sourceOwned.current) return;
    sourceOwned.current = false;
    sourceJoined.current = false;
    setSourceState({ active: false, owned: false, joined: false });
    const body = JSON.stringify({
      client: sourceClient.current,
      release: true,
    });
    navigator.sendBeacon(
      '/api/studio/source',
      new Blob([body], { type: 'application/json' })
    );
  }
  function leave() {
    sourceJoined.current = false;
    generation.current++;
    session.current?.close();
    session.current = null;
    setStage(emptyStage);
    setJoined(false);
    release(devices.current);
    devices.current = null;
    setLocal(null);
    releaseHostSource();
  }
  const exit = useEffectEvent(leave);
  const syncSource = useEffectEvent(async () => {
    if (!host || denied) return;
    try {
      const next = await post<{
        active: boolean;
        owned: boolean;
        joined: boolean;
      }>('/api/studio/source', {
        client: sourceClient.current,
        claim: sourceOwned.current,
        joined: sourceJoined.current,
      });
      const lost = sourceOwned.current && !next.owned;
      sourceOwned.current = next.owned;
      setSourceState(next);
      if (lost) {
        exit();
        error(
          t(
            'Источник ведущего используется в другой вкладке. Эта вкладка остаётся пультом.',
            'The host source is used in another tab. This tab remains a control panel.'
          )
        );
      }
    } catch {
      // Desk connectivity already reports stale control state. Keep the
      // current publisher alive during a temporary status request failure.
    }
  });
  useEffect(() => {
    if (!host || denied) return;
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
  }, [denied]);
  useEffect(() => {
    const close = () => exit();
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, []);
  useEffect(() => {
    if (
      session.current &&
      (denied || (callID && session.current.call !== callID))
    )
      exit();
  }, [callID, denied]);
  async function claimHostSource() {
    if (!host) return;
    const next = await post<{
      active: boolean;
      owned: boolean;
      joined: boolean;
    }>('/api/studio/source', {
      client: sourceClient.current,
      claim: true,
      joined: sourceJoined.current,
    });
    sourceOwned.current = next.owned;
    setSourceState(next);
    if (!next.owned)
      throw new Error(
        t(
          'Камера и микрофон ведущего уже используются в другой вкладке. Эта вкладка может управлять эфиром без повторного подключения.',
          'The host camera and microphone are already used in another tab. This tab can control the broadcast without reconnecting.'
        )
      );
  }
  async function acquire(mode: 'audio' | 'video' | 'both') {
    await claimHostSource();
    const current = generation.current;
    const tracks: MediaStreamTrack[] = [];
    const failures: string[] = [];
    for (const kind of ['audio', 'video'] as const) {
      if (mode !== 'both' && kind !== mode) continue;
      try {
        tracks.push(await openInput(kind, selection[kind]));
      } catch (e) {
        failures.push((e as Error).message);
      }
      if (current !== generation.current) {
        tracks.forEach((tr) => tr.stop());
        return;
      }
    }
    if (tracks.length) {
      setMic(true);
      attach(new MediaStream(tracks));
    } else {
      releaseHostSource();
    }
    if (failures.length) error(failures.join(' '));
  }
  function attach(stream: MediaStream) {
    devices.current = stream;
    setLocal(stream);
    setCamera(stream.getVideoTracks().length !== 0);
    for (const track of stream.getTracks())
      track.onended = () => {
        if (devices.current !== stream) return;
        void session.current?.unpublish(track).catch(() => {});
        const left = stream
          .getTracks()
          .filter((tr) => tr.readyState === 'live');
        if (left.length) attach(new MediaStream(left));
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
    const old = local?.getTracks().find((tr) => tr.kind === kind);
    if (local && (old || add)) {
      const track = await openInput(kind, id);
      try {
        if (devices.current !== local) {
          track.stop();
          return;
        }
        if (kind === 'audio') track.enabled = !old || mic;
        if (old) await session.current?.replace(old, track);
        else await session.current?.publish(track);
        if (devices.current !== local) {
          track.stop();
          return;
        }
        const next = new MediaStream([
          ...local.getTracks().filter((tr) => tr !== old),
          track,
        ]);
        attach(next);
        old?.stop();
      } catch (e) {
        track.stop();
        throw e;
      }
    }
    setSelection((prev) => ({ ...prev, [kind]: id }));
  }
  async function join() {
    if (!local || session.current) return;
    await claimHostSource();
    const ticket = host
      ? await post<Ticket>('/api/studio/join', {
          client: sourceClient.current,
        })
      : await post<Ticket>('/api/guest', { code: invite.current || pin });
    if (!host) {
      invite.current = '';
      setPin('');
      setHasLink(false);
      history.replaceState(null, '', '/guest');
    }
    const current: Session = new Session(ticket.call, setStage, () => {
      if (session.current !== current) return;
      leave();
      error(t('Связь со студией прервалась.', 'Disconnected from the call.'));
    });
    session.current = current;
    try {
      await current.connect(ticket, local);
      if (session.current !== current) throw new Error();
      sourceJoined.current = true;
      setJoined(true);
      void claimHostSource().catch(() => {});
    } catch {
      if (session.current === current) leave();
      throw new Error(
        t(
          'Не удалось присоединиться к звонку. Проверьте LiveKit.',
          'Could not join the call. Check LiveKit.'
        )
      );
    }
  }
  async function toggleMic() {
    if (!local?.getAudioTracks().length) {
      setMic(true);
      return change('audio', selection.audio, true);
    }
    local?.getAudioTracks().forEach((track) => (track.enabled = !mic));
    setMic(!mic);
  }
  async function toggleCamera() {
    if (!local) return;
    const old = local.getVideoTracks()[0];
    if (!old) return change('video', selection.video, true);
    await session.current?.unpublish(old);
    old.stop();
    if (devices.current === local) {
      if (local.getAudioTracks().length)
        attach(new MediaStream(local.getAudioTracks()));
      else leave();
    }
  }
  return {
    local,
    selection,
    change,
    joined,
    pin,
    setPin,
    hasLink,
    sources,
    acquire,
    join,
    leave,
    mic,
    camera,
    toggleMic,
    toggleCamera,
    sourceActive: host && sourceState.active,
    sourceJoined: host && sourceState.joined,
    sourceBusy: host && sourceState.active && !sourceState.owned,
  };
}
