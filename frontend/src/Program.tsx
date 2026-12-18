import { AudioLevel } from './AudioLevel';
import { Action, IconAction } from './signaliki/controls';
import { useState } from 'react';
import { viewer } from './roles';
import { usePlayback } from './usePlayback';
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
  const { ref, status, play, reconnect, monitorAudio } = usePlayback(
    run,
    preview
  );
  const [internalMuted, setInternalMuted] = useState(true);
  const muted = controlledMuted ?? internalMuted;
  return (
    <div className="program" data-preview={preview || undefined}>
      <video
        data-program
        ref={ref}
        muted={muted}
        playsInline
        autoPlay
        aria-label={
          preview
            ? t('Предпросмотр программы', 'Program preview')
            : t('Программа в эфире', 'Live program')
        }
      />
      {status === 'loading' && (
        <div className="notice" role="status">
          {t('Загрузка эфира…', 'Loading stream…')}
        </div>
      )}
      {status === 'stalled' && (
        <div className="notice" role="status">
          {t(
            'Сигнал приостановлен. Проверяем соединение…',
            'Signal stalled. Checking connection…'
          )}
        </div>
      )}
      {status === 'blocked' && (
        <Action className="notice" onClick={play}>
          {t('Воспроизвести', 'Play')}
        </Action>
      )}
      {status === 'error' && (
        <div className="notice" role="alert">
          <p>
            {t(
              'Не удалось воспроизвести этот поток. Проверьте соединение.',
              'Could not play this stream. Check the connection.'
            )}
          </p>
          <Action variant="secondary" onClick={reconnect}>
            {t('Переподключиться', 'Reconnect')}
          </Action>
        </div>
      )}
      {preview && status === 'playing' && monitorAudio && (
        <AudioLevel
          stream={monitorAudio}
          label={t('Уровень программы', 'Program level')}
        />
      )}
      {(viewer || preview) && (
        <div className="playerButtons">
          <IconAction
            icon={muted ? 'mute' : 'volume'}
            onClick={() => {
              const next = !muted;
              if (onMutedChange) onMutedChange(next);
              else setInternalMuted(next);
              play();
            }}
            label={
              preview
                ? muted
                  ? t('Слушать программу', 'Monitor program')
                  : t('Выключить контроль звука', 'Stop audio monitor')
                : muted
                  ? t('Включить звук', 'Unmute')
                  : t('Выключить звук', 'Mute')
            }
          />
          <IconAction
            icon="fullscreen"
            label={t('На весь экран', 'Fullscreen')}
            onClick={() => void ref.current?.requestFullscreen?.()}
          />
        </div>
      )}
    </div>
  );
}
