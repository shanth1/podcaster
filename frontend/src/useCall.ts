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
  const [hasLink, setHasLink] = useState(() => !!location.hash.slice(1));
  const invite = useRef(location.hash.slice(1));
  const sources: Source[] = [...stage.sources];
  if (local && role !== 'viewer') sources.unshift({ id: role, stream: local });
  function leave() {
    generation.current++;
    session.current?.close();
    session.current = null;
    setStage(emptyStage);
    setJoined(false);
    release(devices.current);
    devices.current = null;
    setLocal(null);
  }
  const exit = useEffectEvent(leave);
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
  async function acquire(mode: 'audio' | 'video' | 'both') {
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
    const ticket = host
      ? await post<Ticket>('/api/studio/join')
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
      setJoined(true);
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
  };
}
