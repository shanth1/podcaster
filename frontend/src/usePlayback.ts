import { useEffect, useRef, useState } from 'react';
import { reportPresence } from './api';
import { viewer } from './roles';

type PlaybackStatus = 'loading' | 'playing' | 'blocked' | 'stalled' | 'error';

export function usePlayback(run: string, preview: boolean) {
  const ref = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<PlaybackStatus>('loading');
  const [attempt, retry] = useState(0);
  const recovered = useRef(false);
  const [monitorAudio, setMonitorAudio] = useState<MediaStream>();
  function reconnect() {
    recovered.current = false;
    setStatus('loading');
    retry((previous) => previous + 1);
  }
  useEffect(() => {
    const element = ref.current!;
    const url = preview
      ? '/api/studio/preview/' + run + '/index.m3u8'
      : '/api/program/' + run + '/index.m3u8';
    const id = crypto.randomUUID();
    let active = true;
    let present = false;
    let cleanup = () => {};
    let capture: MediaStream | undefined;
    function measureProgram() {
      if (
        !preview ||
        capture ||
        !('captureStream' in element) ||
        typeof element.captureStream !== 'function'
      )
        return;
      try {
        // Read a copy of the decoded audio. The player's output remains untouched.
        const stream: MediaStream = element.captureStream();
        capture = stream;
        const update = () => {
          if (!active) return;
          const tracks = stream.getAudioTracks();
          setMonitorAudio(tracks.length ? new MediaStream(tracks) : undefined);
        };
        stream.onaddtrack = stream.onremovetrack = update;
        update();
      } catch {
        // Some browsers support capture only for a subset of media sources.
        setMonitorAudio(undefined);
      }
    }
    let presenceTime = -1;
    let videoTime = -1;
    const updatePresence = () => {
      if (!viewer) return;
      const playing =
        !element.paused &&
        element.readyState >= 2 &&
        element.currentTime !== presenceTime;
      presenceTime = element.currentTime;
      if (present || playing)
        void reportPresence(id, run, playing).catch(() => {});
      present = playing;
    };
    const leave = () => {
      if (present)
        navigator.sendBeacon(
          '/api/presence',
          JSON.stringify({ id, run, active: false })
        );
      present = false;
    };
    const presenceTimer = setInterval(updatePresence, 3000);
    const initialTimeout = setTimeout(() => {
      if (active && !element.currentTime) setStatus('error');
    }, 15000);
    let stuck = 0;
    const watchdog = setInterval(() => {
      if (
        !active ||
        element.paused ||
        document.hidden ||
        !element.currentTime
      ) {
        stuck = 0;
        return;
      }
      if (videoTime !== element.currentTime) {
        videoTime = element.currentTime;
        stuck = 0;
        if (element.readyState >= 2)
          setStatus((previous) =>
            previous === 'stalled' ? 'playing' : previous
          );
        return;
      }
      stuck++;
      if (stuck === 1)
        setStatus((previous) =>
          previous === 'playing' ? 'stalled' : previous
        );
      if (stuck === 4) {
        if (recovered.current) {
          setStatus('error');
          return;
        }
        recovered.current = true;
        setStatus('loading');
        retry((previous) => previous + 1);
      }
    }, 2000);
    element.onplaying = () => {
      if (!active) return;
      clearTimeout(initialTimeout);
      videoTime = element.currentTime;
      setStatus('playing');
      measureProgram();
      updatePresence();
    };
    element.oncanplay = () => {
      if (element.paused && active)
        void element.play().catch((cause) => {
          if (!active) return;
          clearTimeout(initialTimeout);
          setStatus(cause.name === 'NotAllowedError' ? 'blocked' : 'error');
        });
    };
    element.onwaiting = () => {
      if (active) setStatus('stalled');
    };
    element.onstalled = () => {
      if (active) setStatus('stalled');
    };
    element.onpause = leave;
    element.onerror = () => {
      if (active) setStatus('error');
    };
    window.addEventListener('pagehide', leave);
    if (
      !window.MediaSource &&
      element.canPlayType('application/vnd.apple.mpegurl')
    ) {
      element.src = url;
    } else {
      void import('hls.js')
        .then(({ default: Hls }) => {
          if (!active) return;
          if (!Hls.isSupported()) {
            if (element.canPlayType('application/vnd.apple.mpegurl'))
              element.src = url;
            else setStatus('error');
            return;
          }
          const client = new Hls({
            liveSyncDurationCount: 2,
            liveMaxLatencyDurationCount: 5,
            maxBufferLength: 6,
          });
          let recoveries = 0;
          cleanup = () => client.destroy();
          client.on(Hls.Events.ERROR, (_, data) => {
            if (!data.fatal || !active) return;
            console.error('Program playback', data.details, data.error.message);
            const recovery = recoveries++;
            if (recovery === 0 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              setStatus('loading');
              client.startLoad();
            } else if (
              recovery === 0 &&
              data.type === Hls.ErrorTypes.MEDIA_ERROR
            ) {
              setStatus('loading');
              client.recoverMediaError();
            } else {
              setStatus('error');
            }
          });
          client.loadSource(url);
          client.attachMedia(element);
        })
        .catch((cause) => {
          console.error('Program start', cause.message);
          if (active) setStatus('error');
        });
    }
    return () => {
      active = false;
      if (capture) {
        capture.onaddtrack = capture.onremovetrack = null;
        capture.getTracks().forEach((track) => track.stop());
      }
      clearInterval(presenceTimer);
      clearInterval(watchdog);
      clearTimeout(initialTimeout);
      element.oncanplay =
        element.onplaying =
        element.onerror =
        element.onpause =
          null;
      element.onwaiting = element.onstalled = null;
      window.removeEventListener('pagehide', leave);
      leave();
      cleanup();
      element.removeAttribute('src');
      element.load();
    };
  }, [run, attempt, preview]);
  function play() {
    void ref.current?.play().catch(() => setStatus('error'));
  }
  return { ref, status, play, reconnect, monitorAudio };
}
