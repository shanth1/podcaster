import { Icon } from './signaliki/icons';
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
  const ready = desk?.renderer === 'healthy';
  const launchBlocked = blocked || station.mixBusy || !ready;
  const gpuOnly = config.scenes.find((s) => s.id === desk?.mix.scene)?.gpuOnly;
  const canUseServer =
    !gpuOnly && desk?.engines?.server && desk.mix.engine !== 'server';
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
              offline || !desk.renderer
                ? 'unknown'
                : desk.renderer === 'healthy'
                  ? 'active'
                  : 'fault'
            }
            label={
              offline || !desk.renderer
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
      {desk && !ready && !offline && !outputActive && !stopping && (
        <div className="stack">
          <p className="hint">
            {gpuOnly && !desk.engines?.gpu
              ? t(
                  'Этой сцене нужен GPU. Выберите сцену с поддержкой CPU.',
                  'This scene needs a GPU. Choose a CPU-compatible scene.'
                )
              : desk.engines?.server || desk.engines?.cpu || desk.engines?.gpu
                ? t(
                    'Выбранный режим недоступен. Смените режим рендера.',
                    'Selected mode unavailable. Change the rendering mode.'
                  )
                : t(
                    'Для запуска включите рендер на сервере или подключите внешний воркер. Настройки можно менять сейчас.',
                    'Enable rendering on the server or connect an external worker to start. Settings are available now.'
                  )}
          </p>
          {canUseServer && (
            <Action
              variant="secondary"
              disabled={blocked || station.mixBusy}
              onClick={() =>
                execute(
                  () => station.setMix({ ...desk.mix, engine: 'server' }),
                  'mix'
                )
              }
            >
              {t('Выбрать CPU сервера', 'Use server CPU')}
            </Action>
          )}
        </div>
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
            <Action
              disabled={launchBlocked}
              onClick={() => execute(() => start())}
            >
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
              disabled={launchBlocked || !canStart}
              onClick={() => execute(() => start())}
            >
              {t('Начать эфир', 'Go live')}
            </Action>
            <Action
              variant="secondary"
              disabled={launchBlocked || !canStart}
              onClick={() => execute(() => prepare())}
            >
              {t('Подготовить предпросмотр', 'Prepare preview')}
            </Action>
            <Action
              variant="secondary"
              disabled={launchBlocked}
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
            {t('Скачать запись', 'Download recording')}
            <Icon name="download" />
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
      <Archive
        canDelete={!config.passkeys || !!config.owner}
        state={desk?.record}
      />
    </section>
  );
}
