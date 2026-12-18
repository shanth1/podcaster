import { AudioLevel } from './AudioLevel';
import { Action } from './signaliki/controls';
import { t } from './language';
import { useEffect, useRef, useState } from 'react';
import { names } from './roles';
import type { Source } from './media';

function participantName(source: Source) {
  if (source.role === 'host') return names.host;
  const suffix = source.id.startsWith('guest-')
    ? source.id.slice(6, 10).toUpperCase()
    : '';
  return names.guest + (suffix ? ' ' + suffix : '');
}

export function Tile({
  source,
  local,
  muted,
}: {
  source: Source;
  local: boolean;
  muted: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    const player = video.current!;
    player.srcObject = source.stream;
    let active = true;
    let previousTime = 0;
    const play = () => {
      player
        .play()
        .then(() => {
          if (active) {
            setBlocked(false);
            setStalled(false);
          }
        })
        .catch(() => {
          if (active) setBlocked(true);
        });
    };
    const waiting = () => setStalled(true);
    const playing = () => setStalled(false);
    player.addEventListener('waiting', waiting);
    player.addEventListener('stalled', waiting);
    player.addEventListener('playing', playing);
    play();
    let frozen = 0;
    const resume = () => {
      if (
        document.hidden ||
        !active ||
        source.cameraMuted ||
        !source.stream.getVideoTracks().length
      )
        return;
      previousTime = -1;
      frozen = 0;
      play();
    };
    document.addEventListener('visibilitychange', resume);
    const watchdog = window.setInterval(() => {
      if (
        !active ||
        source.screen ||
        document.hidden ||
        source.cameraMuted ||
        !source.stream.getVideoTracks().length
      )
        return;
      const frames =
        player.getVideoPlaybackQuality?.().totalVideoFrames ||
        player.currentTime;
      frozen = frames === previousTime ? frozen + 1 : 0;
      if (frozen === 1) {
        player.srcObject = source.stream;
        play();
      }
      setStalled(frozen > 1);
      previousTime = frames;
    }, 2000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', resume);
      clearInterval(watchdog);
      player.removeEventListener('waiting', waiting);
      player.removeEventListener('stalled', waiting);
      player.removeEventListener('playing', playing);
      player.srcObject = null;
    };
  }, [source.stream, source.cameraMuted, source.screen]);
  const name =
    (source.screen ? t('Экран · ', 'Screen · ') : '') + participantName(source);
  return (
    <div
      className="tile"
      data-person={source.id}
      data-screen={source.screen}
      data-quality={source.quality}
    >
      <video
        ref={video}
        autoPlay
        playsInline
        muted={local || muted}
        title={name}
        aria-label={name}
      />
      {(source.cameraMuted || !source.stream.getVideoTracks().length) && (
        <div className="audioOnly">
          <span aria-hidden="true">◉</span>{' '}
          {t('Камера выключена', 'Camera off')}
        </div>
      )}
      {stalled && !source.cameraMuted && (
        <div className="notice" role="status">
          {t('Видеосигнал приостановлен', 'Video signal stalled')}
        </div>
      )}
      <span className="participant-label">
        <b>
          {name}
          {local ? t(' · Вы', ' · You') : ''}
        </b>
        {source.screen && !source.audioMuted && (
          <small>{t('Со звуком', 'With audio')}</small>
        )}
        {!source.screen && source.audioMuted && (
          <small
            role="img"
            aria-label={t('Микрофон выключен', 'Microphone off')}
          >
            ◌ {t('Без звука', 'Muted')}
          </small>
        )}
        {(source.quality === 'poor' || source.quality === 'lost') && (
          <small role="status">! {t('Слабая связь', 'Weak connection')}</small>
        )}
        {local &&
          !source.audioMuted &&
          source.stream.getAudioTracks().length > 0 && (
            <AudioLevel
              stream={source.stream}
              label={
                source.screen
                  ? t('Звук экрана', 'Screen audio')
                  : t('Вход микрофона', 'Microphone input')
              }
            />
          )}
      </span>
      {blocked && (
        <Action
          variant="secondary"
          className="play"
          onClick={() =>
            video.current
              ?.play()
              .then(() => setBlocked(false))
              .catch(() => setBlocked(true))
          }
        >
          {t('Воспроизвести', 'Play')}
        </Action>
      )}
    </div>
  );
}
