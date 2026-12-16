import { post, type Config } from './api';
import { t } from './language';
import { Action } from './signaliki/controls';
import { Indicator } from './signaliki/indicators';
import type { useStation } from './useStation';
import { Mixer } from './Mixer';
import { Archive } from './Archive';

type Props = {
  station: ReturnType<typeof useStation>;
  config: Config;
  blocked: boolean;
  canStart: boolean;
  start: () => Promise<void>;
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

export function Desk({ station, config, blocked, canStart, start }: Props) {
  const { run, desk, offline, execute, updateDesk } = station;
  const live = run?.phase === 'live';
  const active = live || run?.phase === 'starting';
  const writing = desk?.record === 'writing';
  const saving = desk?.record === 'saving';
  function stop() {
    if (!run?.runId) return;
    if (
      window.confirm(
        writing
          ? t(
              'Завершить эфир для всех зрителей и остановить запись? Звонок продолжится.',
              'End the broadcast for all viewers and stop recording? The call will continue.'
            )
          : t(
              'Завершить эфир для всех зрителей? Звонок продолжится.',
              'End the broadcast for all viewers? The call will continue.'
            )
      )
    )
      void execute(() => post('/api/studio/' + run.runId + '/stop'));
  }
  return (
    <section className="stack desk">
      <div className="strip">
        <h2>{t('Микшер', 'Mixer')}</h2>
        <RecordingStatus state={offline ? undefined : desk?.record} />
      </div>
      {desk && (
        <Mixer
          config={config}
          desk={desk}
          busy={blocked}
          live={live}
          offline={offline}
          update={(mix) => execute(() => updateDesk('/api/studio/mix', mix))}
        />
      )}
      {run?.phase === 'failed' && (
        <p role="alert">
          {t(
            'Проверьте подключение воркера и входящий сигнал.',
            'Check the renderer and incoming media.'
          )}
        </p>
      )}
      <div className="controls broadcast">
        {active ? (
          <Action
            className="danger"
            variant="secondary"
            disabled={blocked || !run.runId}
            onClick={stop}
          >
            {t('Завершить эфир', 'End broadcast')}
          </Action>
        ) : (
          <Action
            disabled={blocked || !canStart}
            onClick={() => execute(start)}
          >
            {t('Начать эфир', 'Go live')}
          </Action>
        )}
        {live && (
          <Action
            variant={writing ? 'secondary' : 'primary'}
            disabled={blocked || saving || !run.runId}
            onClick={() =>
              execute(() =>
                updateDesk('/api/studio/' + run.runId + '/record', {
                  start: !writing,
                })
              )
            }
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
      {!active && !canStart && (
        <p>
          {t(
            'Включите камеру или микрофон в разделе «Связь».',
            'Enable your camera or microphone in Call.'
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
      <Archive state={desk?.record} />
    </section>
  );
}
