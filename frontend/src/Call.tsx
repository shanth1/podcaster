import { useState } from 'react';
import { host } from './roles';
import type { Config } from './api';
import { t } from './language';
import {
  Action,
  ActionLink,
  DigitField,
  IconAction,
  Segments,
} from './signaliki/controls';
import {
  Cluster,
  Stack,
  MediaFrame,
  SplitLayout,
  InlineNotice,
} from './signaliki/surface';
import { Indicator } from './signaliki/indicators';
import { SignalField, type Display } from './signaliki/graphics';
import type { useStation } from './useStation';
import { useCall } from './useCall';
import { Tile } from './Stage';
import { DevicePanel } from './DevicePanel';
import { GuestSharing } from './Sharing';
import { Desk, RecordingStatus } from './Desk';
import { Chat } from './Chat';
import { Program } from './Program';
import type { EndReason } from './media';

type Props = {
  station: ReturnType<typeof useStation>;
  config: Config;
  display: Display;
};
type Controller = ReturnType<typeof useCall>;

function failureMessage(code?: string) {
  switch (code) {
    case 'gpu_failed':
      return t(
        'Сбой GPU. Выберите другой режим и повторите запуск.',
        'GPU failed. Choose another mode and restart.'
      );
    case 'renderer_unavailable':
    case 'renderer_disconnected':
      return t(
        'Рендер отключился. Проверьте режим и начните эфир заново.',
        'Renderer disconnected. Check the mode and restart.'
      );
    case 'host_media_missing':
      return t(
        'Нет сигнала ведущего. Войдите в звонок или выберите «Эфир без звонка».',
        'No host input. Join the call or choose “Broadcast without call”.'
      );
    case 'livekit_failed':
      return t(
        'Нет связи с медиасервером. Повторите запуск.',
        'Media server unavailable. Try again.'
      );
    case 'encoder_failed':
      return t(
        'Ошибка кодирования видео. Проверьте рендер.',
        'Encoding failed. Check the renderer.'
      );
    case 'output_stalled':
      return t(
        'Программа прервалась. Проверьте рендер и повторите запуск.',
        'Program interrupted. Check rendering and restart.'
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

function GuestGate({ station }: Pick<Props, 'station'>) {
  const [pin, setPin] = useState('');
  const { busy, execute, login } = station;
  return (
    <section className="stack entry" aria-labelledby="guest-gate">
      <h2 id="guest-gate">{t('Вход по приглашению', 'Invitation required')}</h2>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          void execute(() => login(pin));
        }}
      >
        <DigitField
          label={t('Код гостя', 'Guest code')}
          length={8}
          placeholder="00000000"
          autoComplete="one-time-code"
          value={pin}
          onChange={setPin}
          error={station.error || undefined}
          hint={t(
            'Восемь цифр из приглашения ведущего',
            'Eight digits from the host’s invitation'
          )}
        />
        <Action type="submit" disabled={busy || pin.length !== 8}>
          {busy ? t('Проверяем…', 'Checking…') : t('Продолжить', 'Continue')}
        </Action>
      </form>
    </section>
  );
}

function endReason(reason?: EndReason) {
  switch (reason) {
    case 'kicked':
      return t(
        'Ведущий отключил вас от звонка.',
        'The host removed you from the call.'
      );
    case 'call_closed':
      return t(
        'Ведущий завершил звонок для всех участников.',
        'The host ended the call for everyone.'
      );
    case 'publisher_transferred':
      return t(
        'Устройства переданы другой вкладке.',
        'Devices were transferred to another tab.'
      );
    case 'access_revoked':
      return t('Доступ к звонку отозван.', 'Call access was revoked.');
    case 'network_failed':
      return t(
        'Связь прервана. Можно повторить подключение.',
        'Connection lost. You can reconnect.'
      );
    default:
      return t('Звонок завершён.', 'Call ended.');
  }
}

function SessionEnded({
  call,
  reason,
}: {
  call: Controller;
  reason?: EndReason;
}) {
  const recoverable =
    (reason === 'network_failed' || reason === 'publisher_transferred') &&
    (host || !!call.membership);
  return (
    <section className="stack entry" role="alert">
      <h2>{t('Соединение завершено', 'Connection ended')}</h2>
      <p>{endReason(reason)}</p>
      <div className="controls">
        {recoverable && (
          <Action onClick={call.resetEnded}>
            {t('Настроить и повторить', 'Set up and retry')}
          </Action>
        )}
        <ActionLink href="/" variant="secondary">
          {t('На главную', 'Back home')}
        </ActionLink>
      </div>
    </section>
  );
}

export default function Call({ station, config, display }: Props) {
  const {
    run,
    desk,
    allowed,
    offline,
    busy,
    execute,
    setError,
    startBroadcast,
    prepareBroadcast,
    closeCall: closeOnServer,
  } = station;
  const call = useCall(
    host ? desk?.call : config.call,
    setError,
    host ? undefined : config.guest
  );
  const [muted, setMuted] = useState(false);
  const [monitorRun, setMonitorRun] = useState<string>();
  const [view, setView] = useState('call');
  const live = run?.phase === 'live';
  const programAvailable = live || run?.phase === 'ready';
  const monitoring = programAvailable && monitorRun === run?.runId;
  const publicActive = live || run?.phase === 'starting';
  const active =
    publicActive ||
    run?.phase === 'preparing' ||
    run?.phase === 'ready' ||
    run?.phase === 'stopping';
  const blocked = busy || offline || !run || !desk || run.phase === 'stopping';
  const scene = config.scenes.find((item) => item.id === desk?.mix.scene);

  async function closeCall() {
    await closeOnServer();
    call.leave();
  }

  if (!host && (station.ended || call.phase === 'ended'))
    return (
      <SessionEnded call={call} reason={station.ended ?? call.endReason} />
    );
  if (!host && !call.membership) return <GuestGate station={station} />;
  const chat = __CHAT__ && allowed && publicActive && run?.runId;

  const callStatus = (
    <Indicator
      state={
        call.phase === 'connected'
          ? 'active'
          : call.phase === 'reconnecting'
            ? 'update'
            : 'idle'
      }
      label={
        call.phase === 'reconnecting'
          ? t('Восстанавливаем связь', 'Reconnecting')
          : call.phase === 'joining'
            ? t('Входим в звонок', 'Joining')
            : call.joined
              ? t('В звонке', 'Connected')
              : call.sourceBusy
                ? t('Источник в другой вкладке', 'Source in another tab')
                : call.local
                  ? t('Локальный предпросмотр', 'Local preview')
                  : t('Устройства выключены', 'Devices off')
      }
    />
  );

  return (
    <>
      {station.recentFailure && (
        <p className="program-error" role="alert">
          {failureMessage(station.recentFailure)}
        </p>
      )}
      {host && (
        <div className="mobile-desk">
          <Segments
            label={t('Управление', 'Controls')}
            value={view}
            onChange={setView}
            options={[
              { value: 'call', label: t('Связь', 'Call') },
              { value: 'mixer', label: t('Эфир', 'Broadcast') },
            ]}
          />
          {monitoring && (
            <Action
              variant="secondary"
              onClick={() => setMonitorRun(undefined)}
            >
              {t(
                'Слушаете программу · Вернуться к звонку',
                'Monitoring program · Return to call'
              )}
            </Action>
          )}
          {view === 'call' && !offline && desk && (
            <div className="sl-meta strip">
              {scene && (
                <span>
                  {t('Сцена', 'Scene')} / {t(scene.name, scene.en)}
                </span>
              )}
              <RecordingStatus state={desk.record} />
            </div>
          )}
          {view === 'mixer' && (
            <div className="sl-meta strip">{callStatus}</div>
          )}
        </div>
      )}
      <SplitLayout
        className="workspace"
        data-view={host ? view : undefined}
        compact={
          !host ? 'both' : view === 'mixer' ? 'aside' : chat ? 'both' : 'main'
        }
        hasAside={host || !!chat}
        main={
          <section className="stack call" aria-label={t('Связь', 'Call')}>
            <div className="strip">
              <h2>
                {call.joined
                  ? t('Звонок', 'Call')
                  : t('Проверка устройств', 'Device check')}
              </h2>
              {callStatus}
            </div>
            {host && call.endReason && (
              <InlineNotice role="status">
                {endReason(call.endReason)}{' '}
                <Action variant="quiet" onClick={call.resetEnded}>
                  {t('Продолжить', 'Continue')}
                </Action>
              </InlineNotice>
            )}
            <MediaFrame
              className="screen"
              frame={
                call.sources.length ? (
                  <div
                    className="participant-grid"
                    style={{
                      gridTemplateColumns: `repeat(${Math.ceil(Math.sqrt(call.sources.length))},minmax(0,1fr))`,
                    }}
                  >
                    {call.sources.map((source) => (
                      <Tile
                        key={source.id}
                        source={source}
                        local={!!source.local}
                        muted={muted || monitoring}
                      />
                    ))}
                  </div>
                ) : (
                  <SignalField {...display} shape="wave" level={0.65} />
                )
              }
              footer={
                !call.joined && !call.sourceBusy
                  ? t('Предпросмотр · Только вы', 'Preview · Only you')
                  : monitoring
                    ? t('Звук: программа с задержкой', 'Audio: delayed program')
                    : call.joined
                      ? muted
                        ? t('Звонок без звука', 'Call muted')
                        : t('Звук: звонок', 'Audio: call')
                      : undefined
              }
            />
            {!host && !call.joined && (
              <p>
                {t(
                  'Ведущий может вывести звонок в эфир и записать его.',
                  'The host can broadcast and record the call.'
                )}
              </p>
            )}
            <Cluster className="call-controls">
              {call.busy && !call.local && (
                <Action variant="quiet" onClick={call.leave}>
                  {t('Отменить', 'Cancel')}
                </Action>
              )}
              {!call.local ? (
                call.sourceBusy ? (
                  <>
                    <p>
                      {t(
                        'Устройства передаются из другой вкладки.',
                        'Devices are publishing from another tab.'
                      )}
                    </p>
                    <Action disabled={call.busy} onClick={call.takeOver}>
                      {t('Продолжить в этой вкладке', 'Continue in this tab')}
                    </Action>
                  </>
                ) : (
                  <>
                    <Action
                      disabled={call.busy}
                      onClick={() => void call.acquire('both')}
                    >
                      {t('Включить камеру и звук', 'Enable camera and audio')}
                    </Action>
                    <Action
                      variant="secondary"
                      disabled={call.busy}
                      onClick={() => void call.acquire('audio')}
                    >
                      {t('Только звук', 'Audio only')}
                    </Action>
                    <Action
                      variant="secondary"
                      disabled={call.busy}
                      onClick={() => void call.acquire('video')}
                    >
                      {t('Только камера', 'Camera only')}
                    </Action>
                  </>
                )
              ) : (
                <>
                  {!call.joined && (
                    <Action disabled={call.busy} onClick={call.join}>
                      {call.phase === 'joining'
                        ? t('Входим…', 'Joining…')
                        : t('Войти в звонок', 'Join call')}
                    </Action>
                  )}
                  <IconAction
                    icon={
                      call.local.getAudioTracks().length && call.mic
                        ? 'mic'
                        : 'micOff'
                    }
                    label={
                      call.local.getAudioTracks().length && call.mic
                        ? t('Выключить микрофон', 'Mute microphone')
                        : t('Включить микрофон', 'Unmute microphone')
                    }
                    disabled={call.busy}
                    onClick={call.toggleMic}
                  />
                  <IconAction
                    icon={call.camera ? 'camera' : 'cameraOff'}
                    label={
                      call.camera
                        ? t('Выключить камеру', 'Disable camera')
                        : t('Включить камеру', 'Enable camera')
                    }
                    disabled={call.busy}
                    onClick={call.toggleCamera}
                  />
                  {call.joined &&
                    (call.canShare ? (
                      <IconAction
                        icon={call.sharingScreen ? 'screenStop' : 'screenShare'}
                        aria-pressed={call.sharingScreen}
                        label={
                          call.sharingScreen
                            ? t('Остановить показ', 'Stop sharing')
                            : t('Показать экран', 'Share screen')
                        }
                        disabled={
                          call.busy ||
                          (!call.sharingScreen && call.phase !== 'connected')
                        }
                        onClick={call.toggleScreen}
                      />
                    ) : (
                      <small>
                        {t(
                          'В этом браузере показ экрана недоступен.',
                          'Screen sharing is unavailable in this browser.'
                        )}
                      </small>
                    ))}
                  {call.sources.some((source) => !source.local) && (
                    <IconAction
                      icon={muted || monitoring ? 'mute' : 'volume'}
                      disabled={monitoring}
                      onClick={() => setMuted(!muted)}
                      label={
                        monitoring
                          ? t('Звонок без звука', 'Call muted')
                          : muted
                            ? t('Слышать участников', 'Unmute participants')
                            : t('Заглушить у себя', 'Mute locally')
                      }
                    />
                  )}
                  <IconAction
                    icon="leave"
                    className="danger"
                    onClick={call.leave}
                    label={
                      call.joined
                        ? t('Выйти из звонка', 'Leave call')
                        : t('Отключить устройства', 'Release devices')
                    }
                  />
                </>
              )}
            </Cluster>
            {call.joined && call.canShare && (
              <p className="hint" role="status">
                {call.sharingScreen
                  ? t(
                      'Экран виден участникам. Системный звук не передаётся.',
                      'Your screen is visible to participants. System audio is off.'
                    )
                  : t(
                      'Показ экрана может сразу попасть в эфир и запись. Выберите только нужное окно.',
                      'Your screen may go directly on air and into the recording. Share only the window you need.'
                    )}
              </p>
            )}
            {!call.sourceBusy && (
              <DevicePanel
                stream={call.local}
                selection={call.selection}
                busy={call.busy}
                change={call.change}
              />
            )}
            {host && desk?.sharing && (
              <GuestSharing
                sharing={desk.sharing}
                share={station.share}
                busy={blocked || station.guestsBusy}
                close={() => void execute(closeCall)}
                joined={call.joined || call.sourceJoined}
                active={active}
              />
            )}
            {!host && live && run.runId && (
              <>
                <h2>
                  {t('Программа в эфире · без звука', 'Live program · muted')}
                </h2>
                <MediaFrame
                  className="screen"
                  frame={<Program key={run.runId} run={run.runId} />}
                />
              </>
            )}
          </section>
        }
        aside={
          <Stack>
            {host && (
              <Desk
                config={config}
                station={station}
                blocked={blocked}
                canStart={call.phase === 'connected' || call.sourceJoined}
                start={startBroadcast}
                prepare={prepareBroadcast}
                monitor={monitoring}
                setMonitor={(enabled) =>
                  setMonitorRun(enabled ? run?.runId : undefined)
                }
              />
            )}
            {chat && (
              <Chat key={chat} run={chat} membership={call.membership?.id} />
            )}
          </Stack>
        }
      />
    </>
  );
}
