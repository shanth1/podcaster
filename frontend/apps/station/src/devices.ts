import { useEffect, useState } from 'react';
import { t } from './language';

export type Input = 'audio' | 'video';
export type Selection = Record<Input, string>;
type Permissions = Record<Input, PermissionState | 'unknown'>;
export const inputName = (kind: Input) =>
  kind === 'audio' ? t('Микрофон', 'Microphone') : t('Камера', 'Camera');

export function accessError(kind: Input, reason: unknown) {
  const code = reason instanceof Error ? reason.name : 'UnknownError';
  const messages: Record<string, string> = {
    NotAllowedError: t(
      'Доступ запрещён. Проверьте настройки этого сайта и доступ браузера в настройках конфиденциальности ОС.',
      'Access denied. Check permissions for this site and for the browser in system privacy settings.'
    ),
    NotFoundError: t(
      'Устройство не найдено. Подключите его и обновите список.',
      'Device not found. Connect it and refresh the list.'
    ),
    NotReadableError: t(
      'Устройство занято или недоступно. Закройте другие приложения и повторите попытку.',
      'Device unavailable or busy. Close other apps and retry.'
    ),
    OverconstrainedError: t(
      'Выбранный вход недоступен. Выберите другой или системный.',
      'Selected input unavailable. Choose a different input or the default.'
    ),
    SecurityError: t(
      'Браузер блокирует захват. Откройте студию в отдельной вкладке через HTTPS.',
      'Capture blocked. Open the studio directly using HTTPS.'
    ),
    AbortError: t(
      'Подключение прервано. Попробуйте снова.',
      'Capture was interrupted. Try again.'
    ),
    TimeoutError: t(
      'Браузер не ответил. Проверьте ожидающий запрос разрешения.',
      'No response from the browser. Check pending permission prompts.'
    ),
  };
  return new Error(
    inputName(kind) +
      ' · ' +
      (messages[code] ??
        t('Не удалось открыть устройство.', 'Could not open device.')) +
      ' (' +
      code +
      ')'
  );
}

export async function openInput(kind: Input, id: string) {
  if (!window.isSecureContext)
    throw new Error(
      t(
        'Для камеры и микрофона откройте студию через HTTPS или localhost.',
        'Use HTTPS or localhost for media access.'
      )
    );
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error(
      t(
        'В этом браузере недоступен захват устройств.',
        'Media capture is unavailable in this browser.'
      )
    );
  const constraints: MediaTrackConstraints =
    kind === 'video'
      ? {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 25 },
        }
      : {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };
  if (id) constraints.deviceId = { exact: id };
  let timer: number | undefined;
  let late = false;
  try {
    const capture = navigator.mediaDevices
      .getUserMedia({ [kind]: constraints })
      .then((stream) => {
        const track = stream.getTracks().find((tr) => tr.kind === kind);
        stream.getTracks().forEach((tr) => {
          if (late || tr !== track) tr.stop();
        });
        if (!track) throw new DOMException('', 'NotFoundError');
        return track;
      });
    return await Promise.race([
      capture,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => {
          late = true;
          reject(new DOMException('', 'TimeoutError'));
        }, 30000);
      }),
    ]);
  } catch (e) {
    throw accessError(kind, e);
  } finally {
    clearTimeout(timer);
  }
}

export function useInputs(stream: MediaStream | null) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [permissions, setPermissions] = useState<Permissions>({
    audio: 'unknown',
    video: 'unknown',
  });
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let live = true;
    const listeners: PermissionStatus[] = [];
    async function refresh() {
      try {
        const items = await media.enumerateDevices();
        if (live) {
          setDevices(items);
          setFailed(false);
        }
      } catch {
        if (live) setFailed(true);
      }
    }
    void refresh();
    for (const kind of ['audio', 'video'] as const) {
      const name = kind === 'audio' ? 'microphone' : 'camera';
      navigator.permissions
        ?.query({ name: name as PermissionName })
        .then((status) => {
          if (!live) return;
          const update = () => {
            if (live) setPermissions((p) => ({ ...p, [kind]: status.state }));
          };
          status.onchange = () => {
            update();
            void refresh();
          };
          listeners.push(status);
          update();
        })
        .catch(() => {});
    }
    media.addEventListener('devicechange', refresh);
    return () => {
      live = false;
      media.removeEventListener('devicechange', refresh);
      listeners.forEach((s) => (s.onchange = null));
    };
  }, [version, stream]);
  return {
    devices,
    permissions,
    failed,
    refresh: () => setVersion((n) => n + 1),
  };
}
