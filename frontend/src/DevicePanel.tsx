import { IconAction, SelectControl } from './signaliki/controls';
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
          <SelectControl
            key={kind}
            label={inputName(kind)}
            hint={!track && permission !== 'denied' ? label : undefined}
            error={
              unavailable
                ? t('Устройство недоступно', 'Device unavailable')
                : permission === 'denied'
                  ? label
                  : undefined
            }
            disabled={busy || insecure}
            value={selection[kind]}
            onChange={(event) => change(kind, event.target.value)}
          >
            <option value="">{t('Системный выбор', 'System default')}</option>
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
          </SelectControl>
        );
      })}
      <IconAction
        icon="refresh"
        label={t('Обновить список', 'Refresh devices')}
        onClick={refresh}
      />
      {insecure || !navigator.mediaDevices?.getUserMedia ? (
        <p role="alert">
          {t(
            'Нужен HTTPS или localhost и браузер с поддержкой камеры и микрофона.',
            'Open HTTPS or localhost in a browser with media support.'
          )}
        </p>
      ) : (
        failed && (
          <p role="alert">
            {t(
              'Браузер не вернул список устройств.',
              'Could not read device list.'
            )}
          </p>
        )
      )}
    </div>
  );
}
