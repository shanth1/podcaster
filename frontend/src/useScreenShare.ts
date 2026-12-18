import { useState, useRef, type RefObject } from 'react';
import { release, type Session } from './media';
import { t } from './language';

export function useScreenShare(session: RefObject<Session | null>) {
  const [sharing, setSharing] = useState<{
    stream: MediaStream;
    audioEnabled?: boolean;
  } | null>(null);
  const [requestScreenAudio, setRequestScreenAudio] = useState(false);
  const display = useRef<MediaStream | null>(null);
  // Keep the video element attached when the audio changes.
  function show(stream: MediaStream) {
    setSharing({ stream, audioEnabled: stream.getAudioTracks()[0]?.enabled });
  }

  // Release capture synchronously, including while a publication is pending.
  // On call teardown Session.close disconnects all publications together.
  function releaseCapture() {
    const stream = display.current;
    display.current = null;
    setSharing(null);
    setRequestScreenAudio(false);
    const tracks = stream?.getTracks() ?? [];
    for (const track of tracks) track.onended = null;
    release(stream);
    return tracks;
  }

  async function stopScreen(stream: MediaStream) {
    if (display.current !== stream) return;
    const current = session.current;
    await Promise.all(
      releaseCapture().map((track) => current?.unpublish(track))
    );
  }

  async function toggleAudio() {
    const stream = display.current;
    if (!stream) {
      setRequestScreenAudio(!requestScreenAudio);
      return;
    }
    const audio = stream.getAudioTracks()[0];
    if (!audio) return;
    await session.current?.setMuted(audio, audio.enabled);
    if (display.current === stream) show(stream);
  }

  async function toggleScreen() {
    if (display.current) return stopScreen(display.current);
    const current = session.current;
    if (!current) return;
    let stream: MediaStream;
    try {
      const options = {
        video: {
          width: { max: 1920 },
          height: { max: 1080 },
          frameRate: { max: 15 },
        },
        audio: requestScreenAudio,
        systemAudio: requestScreenAudio ? 'include' : 'exclude',
        selfBrowserSurface: 'exclude',
      } as const;
      stream = await navigator.mediaDevices.getDisplayMedia(options);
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
    const sound = requestScreenAudio
      ? stream.getAudioTracks().find((a) => a.readyState === 'live')
      : undefined;
    for (const extra of stream.getTracks()) {
      if (extra !== track && extra !== sound) {
        extra.stop();
        stream.removeTrack(extra);
      }
    }
    display.current = stream;
    const valid = () =>
      current === session.current &&
      display.current === stream &&
      track.readyState === 'live';
    track.onended = () => void stopScreen(stream).catch(() => {});
    if (sound)
      sound.onended = () => {
        if (display.current !== stream) return;
        stream.removeTrack(sound);
        show(stream);
        void current.unpublish(sound).catch(() => {});
      };
    try {
      await current.shareScreen(track);
      if (!valid()) {
        await stopScreen(stream);
        await current.unpublish(track);
        return;
      }
      if (sound && sound.readyState === 'live') {
        try {
          await current.shareScreen(sound);
        } catch {
          // Keep the picture available even if publishing audio fails.
          sound.stop();
          stream.removeTrack(sound);
        }
        if (!valid() || sound.readyState !== 'live') {
          await current.unpublish(sound).catch(() => {});
          stream.removeTrack(sound);
        }
      }
      if (valid()) show(stream);
      else await stopScreen(stream);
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

  return {
    screen: sharing?.stream,
    requestScreenAudio,
    audioEnabled: sharing?.audioEnabled,
    active: () => !!display.current,
    releaseCapture,
    toggleScreen,
    toggleAudio,
  };
}
