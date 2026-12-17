import { Action } from './signaliki/controls';
import { useEffect, useRef, useState } from 'react';
import { viewer, post } from './api';
import { t } from './language';

export function Program({
  run,
  preview = false,
  muted: controlledMuted,
  onMutedChange,
}: {
  run: string;
  preview?: boolean;
  muted?: boolean;
  onMutedChange?: (muted: boolean) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [internalMuted, setInternalMuted] = useState(true);
  const muted = controlledMuted ?? internalMuted;
  const [status, setStatus] = useState<
    'loading' | 'playing' | 'blocked' | 'error'
  >('loading');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const el = ref.current!;
    const url = preview
      ? '/api/studio/preview/' + run + '/index.m3u8'
      : '/api/program/' + run + '/index.m3u8';
    const id = crypto.randomUUID();
    let active = true,
      present = false,
      cleanup = () => {};
    let previous = -1;
    const update = () => {
      if (!viewer) return;
      const playing =
        !el.paused && el.readyState >= 2 && el.currentTime !== previous;
      previous = el.currentTime;
      if (present || playing)
        void post('/api/presence', { run, id, active: playing }).catch(
          () => {}
        );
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
    const timer = setInterval(update, 3000);
    const timeout = setTimeout(() => {
      if (!el.currentTime) setStatus('error');
    }, 15000);
    el.onplaying = () => {
      clearTimeout(timeout);
      setStatus('playing');
      update();
    };
    el.oncanplay = () => {
      if (el.paused && active)
        void el.play().catch((error) => {
          if (!active) return;
          clearTimeout(timeout);
          setStatus(error.name === 'NotAllowedError' ? 'blocked' : 'error');
        });
    };
    el.onpause = leave;
    el.onerror = () => setStatus('error');
    window.addEventListener('pagehide', leave);
    if (
      !window.MediaSource &&
      el.canPlayType('application/vnd.apple.mpegurl')
    ) {
      el.src = url;
    } else {
      void import('hls.js')
        .then(({ default: Hls }) => {
          if (!active) return;
          if (!Hls.isSupported()) {
            if (el.canPlayType('application/vnd.apple.mpegurl')) el.src = url;
            else setStatus('error');
            return;
          }
          const client = new Hls({
            liveSyncDurationCount: 2,
            liveMaxLatencyDurationCount: 5,
            maxBufferLength: 6,
          });
          cleanup = () => client.destroy();
          client.on(Hls.Events.ERROR, (_, data) => {
            if (data.fatal) {
              console.error(
                'Program playback',
                data.details,
                data.error.message
              );
              setStatus('error');
            }
          });
          client.loadSource(url);
          client.attachMedia(el);
        })
        .catch((e) => {
          console.error('Program start', e.message);
          if (active) setStatus('error');
        });
    }
    return () => {
      active = false;
      clearInterval(timer);
      clearTimeout(timeout);
      el.oncanplay = el.onplaying = el.onerror = el.onpause = null;
      window.removeEventListener('pagehide', leave);
      leave();
      cleanup();
      el.removeAttribute('src');
      el.load();
    };
  }, [run, attempt, preview]);
  return (
    <div className="program">
      <video data-program ref={ref} muted={muted} playsInline autoPlay />
      {status === 'loading' && (
        <div className="notice">{t('Загрузка эфира…', 'Loading stream…')}</div>
      )}
      {status === 'blocked' && (
        <Action
          className="notice"
          onClick={() =>
            void ref.current?.play().catch(() => setStatus('error'))
          }
        >
          {t('Воспроизвести', 'Play')}
        </Action>
      )}
      {status === 'error' && (
        <Action
          variant="secondary"
          className="notice"
          onClick={() => {
            setStatus('loading');
            retry(attempt + 1);
          }}
        >
          {t('Переподключиться', 'Reconnect')}
        </Action>
      )}
      {(viewer || preview) && (
        <div className="playerButtons">
          <Action
            variant="secondary"
            aria-pressed={!muted}
            onClick={() => {
              const next = !muted;
              if (onMutedChange) onMutedChange(next);
              else setInternalMuted(next);
              void ref.current?.play().catch(() => setStatus('error'));
            }}
          >
            {preview
              ? muted
                ? t('Слушать программу', 'Monitor program')
                : t('Выключить контроль звука', 'Stop audio monitor')
              : muted
                ? t('Включить звук', 'Unmute')
                : t('Выключить звук', 'Mute')}
          </Action>
          <Action
            variant="secondary"
            aria-label={t('На весь экран', 'Fullscreen')}
            onClick={() => {
              void ref.current?.requestFullscreen?.();
            }}
          >
            ⛶
          </Action>
        </div>
      )}
    </div>
  );
}
