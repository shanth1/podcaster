import { Action } from './signaliki/controls';
import { inputName, useInputs, type Input, type Selection } from './devices';
import { t } from './language';

type Props = {
  stream: MediaStream | null;
  selection: Selection;
  busy: boolean;
  change: (kind: Input, id: string) => void;
};
export function DevicePanel({ stream, selection, busy, change }: Props) {
  const { devices, permissions, failed, refresh } = useInputs(stream);
  const insecure = !window.isSecureContext;
  return (
    <div className="devices">
      {(['video', 'audio'] as const).map((kind) => {
        const inputs = devices.filter(
          (device) => device.kind === kind + 'input' && device.deviceId
        );
        const track = stream?.getTracks().find((tr) => tr.kind === kind);
        const permission = permissions[kind];
        const unavailable =
          selection[kind] &&
          !inputs.some((d) => d.deviceId === selection[kind]);
        const label =
          track?.label ||
          {
            granted: t('Доступ разрешён', 'Allowed'),
            denied: t('Доступ запрещён', 'Blocked'),
            prompt: t('Нужно разрешение', 'Permission required'),
            unknown: t('Статус неизвестен', 'Status unknown'),
          }[permission];
        return (
          <div key={kind}>
            <label>
              {inputName(kind)}
              <select
                disabled={busy || insecure}
                value={selection[kind]}
                onChange={(event) => change(kind, event.target.value)}
              >
                <option value="">
                  {t('Системный выбор', 'System default')}
                </option>
                {unavailable && (
                  <option disabled value={selection[kind]}>
                    {t('Недоступно', 'Unavailable')}
                  </option>
                )}
                {inputs.map((v, i) => (
                  <option key={v.deviceId} value={v.deviceId}>
                    {v.label || inputName(kind) + ' ' + (i + 1)}
                  </option>
                ))}
              </select>
            </label>
            <small
              className={
                permission === 'denied' || unavailable ? 'warning' : ''
              }
            >
              {label}
            </small>
          </div>
        );
      })}
      <Action type="button" variant="quiet" onClick={refresh}>
        {t('Обновить список', 'Refresh devices')}
      </Action>
      {insecure || !navigator.mediaDevices?.getUserMedia ? (
        <p role="alert">
          {t(
            'Нужен HTTPS или localhost и браузер с поддержкой камеры и микрофона.',
            'Open HTTPS or localhost in a browser with media support.'
          )}
        </p>
      ) : (
        <p className="hint">
          {failed
            ? t(
                'Браузер не вернул список устройств.',
                'Could not read device list.'
              )
            : !stream
              ? t(
                  'Браузер может скрывать названия до первого разрешения. Если запроса нет, проверьте настройки сайта и доступ браузера в настройках ОС.',
                  'Device names may be hidden until permission is granted. If no prompt appears, check site and system permissions.'
                )
              : t(
                  'Выбор другого устройства заменит его и в текущем звонке.',
                  'Switching a device also updates the current call.'
                )}
        </p>
      )}
    </div>
  );
}
