import { useEffect, useRef, useState, useEffectEvent } from 'react';
import { role, host, post, type Ticket } from './api';
import { Session, emptyStage, preview, release, type Source } from './media';
import { t } from './language';

export function useCall(
  callID: string | undefined,
  error: (e: string) => void,
  denied: boolean
) {
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [stage, setStage] = useState(emptyStage);
  const [joined, setJoined] = useState(false);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const devices = useRef<MediaStream | null>(null);
  const session = useRef<Session | null>(null);
  const invite = useRef(location.hash.slice(1));
  const sources: Source[] = [...stage.sources];
  if (local && role !== 'viewer') sources.unshift({ id: role, stream: local });
  function leave() {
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
  async function acquire(audioOnly: boolean) {
    const stream = await preview(audioOnly);
    setMic(true);
    attach(stream);
  }
  function attach(stream: MediaStream) {
    devices.current = stream;
    setLocal(stream);
    setCamera(stream.getVideoTracks().length !== 0);
    for (const track of stream.getTracks())
      track.onended = () => {
        if (devices.current !== stream) return;
        if (track.kind === 'video') {
          void session.current?.unpublish(track).catch(() => {});
          attach(new MediaStream(stream.getAudioTracks()));
          error(
            t(
              'Камера отключена. Звук остаётся в звонке.',
              'Camera disconnected. Audio is still connected.'
            )
          );
        } else {
          error(
            t(
              'Микрофон отключён. Подключитесь снова.',
              'Microphone disconnected. Rejoin the call.'
            )
          );
          leave();
        }
      };
  }
  async function join() {
    if (!local || session.current) return;
    const ticket = host
      ? await post<Ticket>('/api/studio/join')
      : await post<Ticket>('/api/guest', { code: invite.current });
    if (!host) {
      invite.current = '';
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
  function toggleMic() {
    local?.getAudioTracks().forEach((track) => (track.enabled = !mic));
    setMic(!mic);
  }
  async function toggleCamera() {
    if (!local) return;
    const old = local.getVideoTracks()[0];
    const next = new MediaStream(local.getAudioTracks());
    if (old) {
      await session.current?.unpublish(old);
      old.stop();
    } else {
      const capture = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 25 },
        },
      });
      const track = capture.getVideoTracks()[0];
      try {
        if (devices.current !== local) {
          release(capture);
          return;
        }
        await session.current?.publish(track);
        next.addTrack(track);
      } catch (e) {
        release(capture);
        throw e;
      }
    }
    if (devices.current === local) attach(next);
    else release(next);
  }
  return {
    local,
    joined,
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
