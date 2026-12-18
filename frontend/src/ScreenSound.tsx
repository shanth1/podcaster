import { t } from './language';
import type { useCall } from './useCall';

type Sharing = Pick<
  ReturnType<typeof useCall>,
  | 'sharingScreen'
  | 'requestScreenAudio'
  | 'screenAudio'
  | 'toggleScreenAudio'
  | 'phase'
  | 'busy'
>;

function hint({ sharingScreen, requestScreenAudio, screenAudio }: Sharing) {
  if (!sharingScreen)
    return requestScreenAudio
      ? t(
          'В браузере выберите вкладку со звуком. Звук всей системы может повторить голоса звонка в эфире и записи.',
          'Select a tab and allow audio in your browser. System audio can echo the call on air and in recordings.'
        )
      : t(
          'Показ экрана может сразу попасть в эфир и запись. Выберите только нужное окно.',
          'Your screen may go directly on air and into the recording. Share only the window you need.'
        );
  if (screenAudio === undefined)
    return requestScreenAudio
      ? t(
          'Экран виден без звука. Для звука повторите показ и разрешите звук вкладки в браузере.',
          'Sharing video only. Share again and allow tab audio in your browser.'
        )
      : t(
          'Экран виден без звука. Чтобы добавить звук, начните показ заново.',
          'Sharing video only. Restart sharing to add audio.'
        );
  return screenAudio
    ? t(
        'Экран и его звук передаются в звонок. Микрофон управляется отдельно.',
        'Sharing screen and audio with the call. The microphone is controlled separately.'
      )
    : t(
        'Звук экрана выключен. Показ продолжается.',
        'Screen audio is muted. Video sharing continues.'
      );
}

export function ScreenSound({ call }: { call: Sharing }) {
  const enabled = call.sharingScreen
    ? call.screenAudio
    : call.requestScreenAudio;
  return (
    <div className="screen-sound">
      {enabled !== undefined && (
        <label>
          <input
            type="checkbox"
            checked={enabled}
            disabled={call.busy || call.phase !== 'connected'}
            onChange={call.toggleScreenAudio}
          />
          {t('Передавать звук экрана', 'Share screen audio')}
        </label>
      )}
      <p className="hint" role="status">
        {hint(call)}
      </p>
    </div>
  );
}
