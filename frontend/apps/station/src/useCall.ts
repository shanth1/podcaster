import { useEffect, useRef, useState, useEffectEvent } from 'react';
import { role, host, post, type Ticket } from './api';
import { Session, emptyStage, preview, release, type Source } from './media';
import { t } from './language';

export function useCall(
  callID: string | undefined,
  error: (e: string) => void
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
    if (callID && session.current && session.current.call !== callID) exit();
  }, [callID]);
  async function acquire(audioOnly: boolean) {
    const stream = await preview(audioOnly);
    devices.current = stream;
    setLocal(stream);
    setMic(true);
    setCamera(!audioOnly);
    for (const track of stream.getTracks())
      track.onended = () => {
        if (devices.current !== stream) return;
        if (track.kind === 'video') {
          setCamera(false);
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
  function toggleCamera() {
    local?.getVideoTracks().forEach((track) => (track.enabled = !camera));
    setCamera(!camera);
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
