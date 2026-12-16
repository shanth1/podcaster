import { Action } from './signaliki/controls';
import { t } from './language';
import { useEffect, useRef, useState } from 'react';
import { names } from './api';
import type { Source } from './media';

function MicrophoneLevel({ stream }: { stream: MediaStream }) {
  const meter = useRef<HTMLMeterElement>(null);
  useEffect(() => {
    if (!window.AudioContext) return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      if (meter.current) meter.current.value = Math.sqrt(peak);
    }, 80);
    return () => {
      clearInterval(timer);
      void context.close();
    };
  }, [stream]);
  return (
    <meter
      ref={meter}
      aria-label={t('Уровень микрофона', 'Microphone level')}
    />
  );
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
  useEffect(() => {
    const player = video.current!;
    player.srcObject = source.stream;
    let active = true;
    player
      .play()
      .then(() => {
        if (active) setBlocked(false);
      })
      .catch(() => {
        if (active) setBlocked(true);
      });
    return () => {
      active = false;
      player.srcObject = null;
    };
  }, [source.stream]);
  return (
    <div className="tile" data-person={source.id}>
      <video
        ref={video}
        autoPlay
        playsInline
        muted={local || muted}
        title={names[source.id]}
      />
      {!source.stream.getVideoTracks().length && (
        <div className="audioOnly">◉ {t('Только звук', 'Audio only')}</div>
      )}
      <span>
        {names[source.id]}
        {local ? t(' · Вы', ' · You') : ''}
        {local && source.stream.getAudioTracks().length > 0 && (
          <MicrophoneLevel stream={source.stream} />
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
