import { Action } from './signaliki/controls';
import { useEffect, useRef, useState } from 'react';
import { path, useArchive } from './useArchive';
import { t } from './language';

function bytes(size: number) {
  return size >= 2 ** 30
    ? (size / 2 ** 30).toFixed(1) + ' GB'
    : (size / 2 ** 20).toFixed(1) + ' MB';
}
function Playback({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const video = ref.current!;
    const url = path + '/' + id + '/index.m3u8';
    let active = true;
    let cleanup = () => {};
    if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = url;
    else
      void import('hls.js')
        .then(({ default: Hls }) => {
          if (!active) return;
          if (!Hls.isSupported()) {
            setError(true);
            return;
          }
          const player = new Hls();
          cleanup = () => player.destroy();
          player.on(Hls.Events.ERROR, (_, data) => {
            if (data.fatal) setError(true);
          });
          player.loadSource(url);
          player.attachMedia(video);
        })
        .catch(() => setError(true));
    return () => {
      active = false;
      cleanup();
      video.removeAttribute('src');
      video.load();
    };
  }, [id]);
  return (
    <>
      <video controls playsInline ref={ref} onError={() => setError(true)} />
      {error && (
        <p role="alert">
          {t(
            'Просмотр недоступен. Скачайте файл.',
            'Preview unavailable. Download the file.'
          )}
        </p>
      )}
    </>
  );
}

export function Archive({
  state,
  canDelete,
}: {
  state?: string;
  canDelete: boolean;
}) {
  const { open, setOpen, list, error, play, setPlay, edit } = useArchive(state);
  return (
    <details
      className="archive"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{t('Записи', 'Recordings')}</summary>
      {error && <p role="alert">{error}</p>}
      {open && list && (
        <>
          <p className="hint">
            {list.items.length} ·{' '}
            {bytes(list.items.reduce((n, i) => n + i.bytes, 0))} ·{' '}
            {t('Свободно', 'Free')} {bytes(list.free)}
          </p>
          {list.items.map((item) => (
            <article key={item.id}>
              <strong>{item.title}</strong>
              <p className="hint">
                {new Date(item.modified).toLocaleString()} · {bytes(item.bytes)}
                {item.partial
                  ? ' · ' + t('Прервана', 'Interrupted')
                  : item.seconds > 0
                    ? ' · ' +
                      Math.floor(item.seconds / 60) +
                      ':' +
                      String(item.seconds % 60).padStart(2, '0')
                    : ''}
              </p>
              <div className="links">
                {item.seconds > 0 && (
                  <Action
                    variant="secondary"
                    onClick={() => setPlay(play === item.id ? '' : item.id)}
                  >
                    {play === item.id
                      ? t('Закрыть', 'Close')
                      : t('Смотреть', 'Watch')}
                  </Action>
                )}
                <a href={path + '/' + item.id + '/file.ts?download'} download>
                  {t('Скачать', 'Download')}
                </a>
                <Action variant="quiet" onClick={() => edit(item, false)}>
                  {t('Переименовать', 'Rename')}
                </Action>
                {canDelete && (
                  <Action
                    className="remove"
                    variant="quiet"
                    onClick={() => edit(item, true)}
                  >
                    {t('Удалить', 'Delete')}
                  </Action>
                )}
              </div>
              {play === item.id && <Playback id={item.id} />}
            </article>
          ))}
        </>
      )}
    </details>
  );
}
