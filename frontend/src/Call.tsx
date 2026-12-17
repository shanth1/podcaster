import { useState } from 'react';
import { host, role, post, type Config } from './api';
import { t } from './language';
import { Action, DigitField, Segments } from './signaliki/controls';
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

type Props = {
  station: ReturnType<typeof useStation>;
  config: Config;
  display: Display;
};

export default function Call({ station, config, display }: Props) {
  const { run, desk, allowed, offline, busy, execute, configure, setError } =
    station;
  const call = useCall(desk?.call, setError, !config.access);
  const [muted, setMuted] = useState(false);
  const [monitorRun, setMonitorRun] = useState<string>();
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
  const [view, setView] = useState('call');
  const scene = config.scenes.find((s) => s.id === desk?.mix.scene);
  const callStatus = (
    <Indicator
      state={call.joined ? 'active' : 'idle'}
      label={
        call.joined
          ? t('В звонке', 'Connected')
          : call.sourceBusy
            ? t('Источник в другой вкладке', 'Source in another tab')
            : call.local
              ? t('Предпросмотр', 'Preview')
              : t('Устройства выключены', 'Devices off')
      }
    />
  );
  async function join() {
    await call.join();
    if (!host) await configure();
  }
  async function start(empty = false) {
    if (!empty && !call.joined && call.local) await join();
    await post('/api/studio/start', { empty });
  }
  async function prepare(empty = false) {
    if (!empty && !call.joined && call.local) await join();
    await post('/api/studio/prepare', { empty });
  }
  async function closeCall() {
    await post('/api/studio/close');
    call.leave();
  }
  return (
    <>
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
            <div className="sl-meta strip">
              {callStatus}
              {call.local && (
                <span>
                  {call.camera
                    ? t('Камера вкл.', 'Camera on')
                    : t('Камера выкл.', 'Camera off')}{' '}
                  ·{' '}
                  {call.local.getAudioTracks().length && call.mic
                    ? t('Микрофон вкл.', 'Mic on')
                    : t('Микрофон выкл.', 'Mic off')}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      <div className="workspace" data-view={host ? view : undefined}>
        <section className="stack call">
          <div className="strip">
            <h2>
              {host ? t('Связь', 'Call') : t('Звонок с ведущим', 'Studio call')}
            </h2>
            {callStatus}
          </div>
          <div className="screen">
            {call.sources.length ? (
              call.sources.map((s) => (
                <Tile
                  key={s.id}
                  source={s}
                  local={s.id === role}
                  muted={muted || monitoring}
                />
              ))
            ) : (
              <SignalField {...display} shape="wave" level={0.65} />
            )}
          </div>
          {!host &&
            !call.joined &&
            (call.hasLink ? (
              <p>
                {t(
                  'Приглашение из ссылки проверим при входе.',
                  'Your invitation will be checked when you join.'
                )}
              </p>
            ) : (
              <DigitField
                label={t('Код гостя', 'Guest code')}
                length={8}
                placeholder="00000000"
                autoComplete="one-time-code"
                value={call.pin}
                onChange={call.setPin}
                hint={t(
                  'Восемь цифр из приглашения ведущего',
                  'Eight digits from the host’s invitation'
                )}
              />
            ))}
          {!host && !call.joined && (
            <p>
              {t(
                'Ведущий может вывести звонок в эфир и записать его.',
                'The host can broadcast and record the call.'
              )}
            </p>
          )}
          <div className="controls">
            {!call.local ? (
              call.sourceBusy ? (
                <p>
                  {t(
                    'Камера и микрофон уже передаются из другой вкладки. Здесь доступны микшер, сцена, запись и доступы без повторного входа в звонок.',
                    'The camera and microphone are already publishing from another tab. Use this tab for the mixer, scene, recording and access without rejoining.'
                  )}
                </p>
              ) : (
                <>
                  <Action
                    disabled={busy}
                    onClick={() => execute(() => call.acquire('both'))}
                  >
                    {t('Включить камеру и звук', 'Enable camera and audio')}
                  </Action>
                  <Action
                    variant="secondary"
                    disabled={busy}
                    onClick={() => execute(() => call.acquire('audio'))}
                  >
                    {t('Только звук', 'Audio only')}
                  </Action>
                  <Action
                    variant="secondary"
                    disabled={busy}
                    onClick={() => execute(() => call.acquire('video'))}
                  >
                    {t('Только камера', 'Camera only')}
                  </Action>
                </>
              )
            ) : (
              <>
                {!call.joined && (
                  <Action disabled={busy} onClick={() => execute(join)}>
                    {t('Войти в звонок', 'Join call')}
                  </Action>
                )}
                <Action
                  variant="secondary"
                  disabled={busy}
                  onClick={() => execute(call.toggleMic)}
                >
                  {call.local.getAudioTracks().length && call.mic
                    ? t('Выключить микрофон', 'Mute microphone')
                    : t('Включить микрофон', 'Unmute microphone')}
                </Action>
                <Action
                  variant="secondary"
                  disabled={busy}
                  onClick={() => execute(call.toggleCamera)}
                >
                  {call.camera
                    ? t('Выключить камеру', 'Disable camera')
                    : t('Включить камеру', 'Enable camera')}
                </Action>
                {call.sources.some((s) => s.id !== role) && (
                  <Action
                    variant="secondary"
                    disabled={monitoring}
                    onClick={() => setMuted(!muted)}
                  >
                    {monitoring
                      ? t('Сырой звук выключен', 'Raw audio muted')
                      : muted
                        ? t('Слышать собеседника', 'Unmute partner')
                        : t('Заглушить у себя', 'Mute partner locally')}
                  </Action>
                )}
                <Action variant="quiet" disabled={busy} onClick={call.leave}>
                  {call.joined
                    ? t('Выйти из звонка', 'Leave call')
                    : t('Отключить устройства', 'Release devices')}
                </Action>
              </>
            )}
          </div>
          <p>
            {!call.joined
              ? call.sourceBusy
                ? t(
                    'Эта вкладка не меняет источник и не разрывает существующий звонок.',
                    'This tab does not replace the source or interrupt the current call.'
                  )
                : t(
                    'До входа в звонок предпросмотр виден только вам.',
                    'Your preview is private until you join.'
                  )
              : offline || !run
                ? t('Проверяем состояние эфира.', 'Checking broadcast status.')
                : publicActive || run.phase === 'stopping'
                  ? t(
                      'Звонок выходит в эфир. Выход из звонка отключает только ваши устройства.',
                      'The call is on air. Leaving disconnects your devices only.'
                    )
                  : run.phase === 'preparing' || run.phase === 'ready'
                    ? t(
                        'Сцена готовится в разделе «Эфир». Зрители её пока не видят.',
                        'The scene is being prepared in Broadcast. Viewers cannot see it yet.'
                      )
                    : t(
                        'Звонок слышат только участники. Ведущий запускает эфир отдельно.',
                        'Only participants hear the call until the host goes live.'
                      )}
          </p>
          {!call.sourceBusy && (
            <DevicePanel
              stream={call.local}
              selection={call.selection}
              busy={busy}
              change={(kind, id) => execute(() => call.change(kind, id))}
            />
          )}
          {host && desk && (
            <GuestSharing
              busy={blocked}
              execute={execute}
              close={closeCall}
              joined={call.joined}
              guestActive={desk.guestActive ?? false}
              active={active}
            />
          )}
          {!host && live && run.runId && (
            <>
              <h2>
                {t('Выход в эфир · без звука', 'Program monitor · muted')}
              </h2>
              <div className="screen">
                <Program key={run.runId} run={run.runId} />
              </div>
            </>
          )}
        </section>
        {(host || (__CHAT__ && allowed)) && (
          <div className="stack">
            {host && (
              <Desk
                config={config}
                station={station}
                blocked={blocked}
                canStart={!!call.local || call.sourceJoined}
                start={start}
                prepare={prepare}
                monitor={monitoring}
                setMonitor={(active) => setMonitorRun(active ? run?.runId : undefined)}
              />
            )}
            {__CHAT__ && allowed && publicActive && run?.runId && (
              <Chat key={run.runId} run={run.runId} joined={call.joined} />
            )}
          </div>
        )}
      </div>
    </>
  );
}
