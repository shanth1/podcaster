import type { Config } from './api';
import { t } from './language';
import { Action } from './signaliki/controls';
import { Indicator } from './signaliki/indicators';
import type { useStation } from './useStation';
import { Mixer } from './Mixer';
import { Archive } from './Archive';
import { Program } from './Program';
import { ViewerAccess } from './Sharing';
import { MediaFrame } from './signaliki/surface';

type Props = {
  station: ReturnType<typeof useStation>;
  config: Config;
  blocked: boolean;
  canStart: boolean;
  start: (empty?: boolean) => Promise<void>;
  prepare: (empty?: boolean) => Promise<void>;
  monitor: boolean;
  setMonitor: (active: boolean) => void;
};

export function RecordingStatus({ state }: { state?: string }) {
  const writing = state === 'writing';
  const saving = state === 'saving';
  return (
    <span role="status" className={writing ? 'recording' : ''}>
      <Indicator
        state={
          state === undefined
            ? 'unknown'
            : writing
              ? 'active'
              : saving
                ? 'update'
                : state === 'failed'
                  ? 'fault'
                  : 'idle'
        }
        label={
          state === undefined
            ? t('Запись · нет данных', 'Recording · unknown')
            : writing
              ? t('Идёт запись', 'Recording')
              : saving
                ? t('Сохраняем запись…', 'Saving recording…')
                : state === 'failed'
                  ? t('Ошибка записи', 'Recording failed')
                  : t('Без записи', 'Not recording')
        }
      />
    </span>
  );
}

function failureMessage(code?: string) {
  switch (code) {
    case 'gpu_failed':
      return t(
        'Сбой GPU. Проверьте Bevy или выберите автоматический режим и повторите запуск.',
        'GPU failed. Check Bevy or choose Auto and start again.'
      );
    case 'renderer_unavailable':
    case 'renderer_disconnected':
      return t(
        'Воркер рендера отключён. Запустите его и начните эфир заново.',
        'The renderer worker disconnected. Start it and begin a new broadcast.'
      );
    case 'host_media_missing':
      return t(
        'Нет входящего сигнала ведущего. Войдите в звонок с камерой или микрофоном либо выберите эфир без звонка.',
        'No host input. Join with a camera or microphone, or choose a broadcast without a call.'
      );
    case 'livekit_failed':
      return t(
        'Рендерер не подключился к медиасерверу. Проверьте LiveKit и повторите.',
        'The renderer could not connect to the media server. Check LiveKit and try again.'
      );
    case 'encoder_failed':
      return t(
        'Ошибка кодировщика. Проверьте FFmpeg на машине воркера.',
        'Encoder failure. Check FFmpeg on the worker machine.'
      );
    case 'output_stalled':
      return t(
        'Выход программы перестал обновляться. Проверьте воркер и повторите запуск.',
        'Program output stopped updating. Check the worker and restart the broadcast.'
      );
    case 'input_lost':
      return t(
        'Все источники пропали. Восстановите сигнал и начните эфир заново.',
        'All inputs were lost. Restore the signal and begin a new broadcast.'
      );
    default:
      return t(
        'Проверьте подключение воркера и входящий сигнал.',
        'Check the renderer and incoming media.'
      );
  }
}

export function Desk({
  station,
  config,
  blocked,
  canStart,
  start,
  prepare,
  monitor,
  setMonitor,
}: Props) {
  const { run, desk, offline, execute } = station;
  const phase = run?.phase;
  const live = phase === 'live';
  const publicActive = live || phase === 'starting';
  const previewActive = phase === 'preparing' || phase === 'ready';
  const outputActive = publicActive || previewActive;
  const stopping = phase === 'stopping';
  const writing = desk?.record === 'writing';
  const saving = desk?.record === 'saving';
  const programRun = live || phase === 'ready' ? run?.runId : undefined;

  function stop() {
    if (!run?.runId) return;
    const question = previewActive
      ? t(
          'Остановить приватный предпросмотр? Звонок продолжится.',
          'Stop the private preview? The call will continue.'
        )
      : writing
        ? t(
            'Завершить эфир для всех зрителей и остановить запись? Звонок продолжится.',
            'End the broadcast for all viewers and stop recording? The call will continue.'
          )
        : t(
            'Завершить эфир для всех зрителей? Звонок продолжится.',
            'End the broadcast for all viewers? The call will continue.'
          );
    if (window.confirm(question))
      void execute(() => station.stopBroadcast(run.runId!));
  }

  return (
    <section className="stack desk">
      <div className="strip">
        <h2>{t('Эфир', 'Broadcast')}</h2>
        <RecordingStatus state={offline ? undefined : desk?.record} />
      </div>
      {desk && (
        <div className="sl-meta strip">
          <Indicator
            state={
              offline || !desk.renderer || desk.renderer === 'unknown'
                ? 'unknown'
                : desk.renderer === 'healthy'
                  ? 'active'
                  : 'fault'
            }
            label={
              offline || !desk.renderer || desk.renderer === 'unknown'
                ? t('Рендер · нет данных', 'Renderer · unknown')
                : desk.renderer === 'healthy'
                  ? t('Рендер подключён', 'Renderer connected')
                  : t('Рендер недоступен', 'Renderer unavailable')
            }
          />
        </div>
      )}
      {programRun && (
        <>
          <div className="strip">
            <h2>
              {live
                ? t('Программа', 'Program')
                : t('Приватный предпросмотр', 'Private preview')}
            </h2>
            <Indicator
              state={live ? 'active' : 'idle'}
              label={live ? t('В эфире', 'Live') : t('Не в эфире', 'Not live')}
            />
            <span className="sl-meta">
              {monitor
                ? t('Контроль звука включён', 'Audio monitor on')
                : t('Без звука', 'Muted')}
            </span>
          </div>
          <MediaFrame
            className="screen"
            frame={
              <Program
                key={programRun}
                run={programRun}
                preview
                muted={!monitor}
                onMutedChange={(muted) => setMonitor(!muted)}
              />
            }
          />
          <p className="hint">
            {monitor
              ? t(
                  'Фактический HLS-микс с задержкой. Звук звонка временно выключен. Используйте наушники.',
                  'Actual HLS mix with delay. Call audio is temporarily muted. Use headphones.'
                )
              : t(
                  'Включите контроль программы для проверки итогового микса.',
                  'Enable program monitor to check the final mix.'
                )}
          </p>
        </>
      )}
      {phase === 'preparing' && (
        <p role="status">
          {t(
            'Готовим приватный предпросмотр. Зрители пока видят ожидание.',
            'Preparing a private preview. Viewers still see the waiting screen.'
          )}
        </p>
      )}
      {desk && (
        <Mixer
          config={config}
          desk={desk}
          busy={blocked || station.mixBusy}
          live={outputActive}
          offline={offline}
          update={(mix) => execute(() => station.setMix(mix), 'mix')}
        />
      )}
      {phase === 'failed' && <p role="alert">{failureMessage(run?.failure)}</p>}
      {desk?.renderer === 'unavailable' && !offline && phase !== 'failed' && (
        <p role="alert">
          {t(
            'Воркер не отвечает. Новый запуск недоступен; текущий эфир завершится с ошибкой, если выход не восстановится.',
            'The worker is not responding. New starts are unavailable; the current broadcast will fail if output does not recover.'
          )}
        </p>
      )}
      <div className="controls broadcast">
        {publicActive ? (
          <Action
            className="danger"
            variant="secondary"
            disabled={blocked || !run?.runId}
            onClick={stop}
          >
            {t('Завершить эфир', 'End broadcast')}
          </Action>
        ) : previewActive ? (
          <>
            <Action disabled={blocked} onClick={() => execute(() => start())}>
              {t('Начать эфир', 'Go live')}
            </Action>
            <Action
              className="danger"
              variant="secondary"
              disabled={blocked || !run?.runId}
              onClick={stop}
            >
              {t('Остановить предпросмотр', 'Stop preview')}
            </Action>
          </>
        ) : stopping ? (
          <Action disabled>{t('Завершаем…', 'Stopping…')}</Action>
        ) : (
          <>
            <Action
              disabled={blocked || !canStart}
              onClick={() => execute(() => start())}
            >
              {t('Начать эфир', 'Go live')}
            </Action>
            <Action
              variant="secondary"
              disabled={blocked || !canStart}
              onClick={() => execute(() => prepare())}
            >
              {t('Подготовить предпросмотр', 'Prepare preview')}
            </Action>
            <Action
              variant="secondary"
              disabled={blocked}
              onClick={() => execute(() => start(true))}
            >
              {t('Эфир без звонка', 'Broadcast without call')}
            </Action>
          </>
        )}
        {live && run?.runId && (
          <Action
            variant={writing ? 'secondary' : 'primary'}
            disabled={blocked || saving || !run.runId}
            onClick={() => execute(() => station.record(run.runId!, !writing))}
          >
            {writing
              ? t('● Остановить запись', '● Stop recording')
              : t('Записать эфир', 'Record broadcast')}
          </Action>
        )}
        {desk?.record === 'saved' && (
          <a href="/api/studio/file" download>
            {t('Скачать запись ↓', 'Download recording ↓')}
          </a>
        )}
      </div>
      {!publicActive && !previewActive && !stopping && !canStart && (
        <p>
          {t(
            'Чтобы передать свой сигнал, войдите в звонок.',
            'Join the call to broadcast your input.'
          )}
        </p>
      )}
      {desk?.record === 'failed' && (
        <p role="alert">
          {t(
            'Запись не сохранена. Проверьте диск сервера.',
            'Recording failed. Check server storage.'
          )}
        </p>
      )}
      {desk?.sharing && (
        <ViewerAccess
          busy={blocked || station.viewersBusy}
          sharing={desk.sharing}
          share={station.share}
        />
      )}
      <Archive state={desk?.record} />
    </section>
  );
}
