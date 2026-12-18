import { subscribe } from '../../backend/internal/station/web/feed.js';
import { t } from './language';

export type Participant = {
  id: string;
  identity: string;
  name: string;
  state: 'active';
};
export type Config = {
  authorized: boolean;
  passkeys?: boolean;
  owner?: boolean;
  hostSession?: string;
  channel?: string;
  bot?: string;
  feedback?: boolean;
  access: boolean;
  room: string;
  guest?: Participant;
  call?: string;
  scenes: { id: string; name: string; en: string; gpuOnly?: boolean }[];
};
export type Run = {
  phase:
    | 'idle'
    | 'preparing'
    | 'ready'
    | 'starting'
    | 'live'
    | 'stopping'
    | 'ended'
    | 'failed';
  runId?: string;
  failure?: string;
};
export type Ticket = {
  url: string;
  token: string;
  call: string;
  identity: string;
  expiresAt: string;
};
export type Panel = {
  Source: number;
  X: number;
  Y: number;
  Width: number;
  Height: number;
  Cube: boolean;
};
export type VideoSource = { owner: string; kind: 'camera' | 'screen' };
export type Engine = 'auto' | 'server' | 'cpu' | 'gpu';
export type Mix = {
  sources: VideoSource[];
  engine: Engine;
  actual: Exclude<Engine, 'auto'> | '';
  effect: '' | 'mono' | 'sepia';
  scene: string;
  levels: Record<string, number>;
  screenLevels?: Record<string, number>;
  revision: number;
  applied: number;
  fallback: boolean;
};
export type Desk = {
  mix: Mix;
  viewers: number;
  record: string;
  call: string;
  layouts?: Record<string, Panel[]>;
  engines?: Record<Exclude<Engine, 'auto'>, boolean>;
  renderer?: 'unknown' | 'unavailable' | 'healthy';
  participants?: Participant[];
  callRevision?: number;
  sharing?: Sharing;
};
export type Offer = { id: string; code: string; pin: string; expires: string };
export type Sharing = {
  call: {
    id: string;
    revision: number;
    capacity: number;
    invitations: Offer[];
    guests: Participant[];
  };
  viewers: {
    mode: 'open' | 'code';
    revision: number;
    invitation?: Offer;
    sessions: number;
  };
  permanentKey: boolean;
};
export const base = '/api/rooms/' + __SITE__.room;

export class AccessLost extends Error {
  reason: 'kicked' | 'call_closed' | 'access_revoked';
  constructor(reason: AccessLost['reason']) {
    super(t('Доступ завершён.', 'Access ended.'));
    this.reason = reason;
  }
}
// Prevent a stale Studio tab from controlling a different sign-in in this browser.
let hostSession = '';
export async function request<T>(
  path: string,
  body?: object,
  headers?: Record<string, string>
): Promise<T> {
  if (
    hostSession &&
    !['/api/config', '/api/access/begin', '/api/access/finish'].includes(path)
  ) {
    headers = { ...headers, 'X-Studio-Session': hostSession };
  }
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body
      ? {
          ...headers,
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        }
      : headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (data.error === 'access_required' || data.error === 'host_required')
    throw new AccessLost('access_revoked');
  if (data.error === 'kicked' || data.error === 'call_closed')
    throw new AccessLost(data.error);
  if (!response.ok) {
    const errors: Record<string, string> = {
      capacity: t('Достигнут предел участников.', 'Participant limit reached.'),
      media_unavailable: t(
        'Нет связи с медиасервером. Повторите вход.',
        'Media server unavailable. Try joining again.'
      ),
      archive_error: t(
        'Проверьте имя записи и доступ к диску.',
        'Check the title and disk access.'
      ),
      invalid_key: t('Проверьте ключ доступа.', 'Check your access key.'),
      invalid_invite: t(
        'Ссылка недействительна или уже использована. Запросите новую у ведущего.',
        'Ask the host for a new invitation.'
      ),
      occupied: t('В студии уже идёт эфир.', 'Studio is on air.'),
      stale_run: t('Эфир уже завершён.', 'This broadcast ended.'),
      renderer_unavailable: t(
        'Выбранный рендер недоступен. Проверьте режим в рубке.',
        'Renderer unavailable. Check the rendering mode in the bridge.'
      ),
      public_access: t(
        'Сначала включите вход зрителей по коду.',
        'Enable code-based viewer access first.'
      ),
      revision_conflict: t(
        'Настройки изменились в другой вкладке. Повторите действие.',
        'Settings changed in another tab. Try again.'
      ),
      media_cleanup_failed: t(
        'Доступ отозван, но медиасервер ещё не подтвердил отключение. Повторите позже.',
        'Access was revoked, but the media server has not confirmed disconnection. Try again later.'
      ),
      identity_required: t(
        'Обновите страницу для восстановления сессии зрителя.',
        'Reload the page to restore the viewer session.'
      ),
      source_busy: t(
        'Источник ведущего уже открыт в другой вкладке. Используйте её устройства или продолжите здесь как пульт.',
        'The host source is already open in another tab. Use its devices or continue here as a control panel.'
      ),
      invalid_source: t(
        'Не удалось проверить владельца источника. Обновите вкладку.',
        'Could not verify the source owner. Reload the tab.'
      ),
      host_required: t(
        'Войдите в студию повторно.',
        'Sign in to the studio again.'
      ),
      invalid_mix: t(
        'Настройки изменились. Попробуйте ещё раз.',
        'Settings changed. Try again.'
      ),
      owner_required: t('Доступно только владельцу.', 'Owner access required.'),
      passkey_failed: t(
        'Не удалось подтвердить ключ. Проверьте срок действия и повторите попытку.',
        'Check the key and expiry, then retry.'
      ),
      access_storage: t(
        'Не удалось сохранить доступ. Проверьте диск станции.',
        'Could not save access. Check station storage.'
      ),
      invalid_label: t('Сократите название.', 'Use a shorter label.'),
      slow_down: t(
        'Слишком часто. Подождите несколько секунд.',
        'Please wait a few seconds.'
      ),
    };
    throw new Error(
      errors[data.error] ||
        t('Нет доступа. Обновите страницу.', 'Access denied. Reload the page.')
    );
  }
  if (path === '/api/config' && location.pathname === '/studio')
    hostSession = data.hostSession ?? '';
  return data;
}
export function guestHeaders(id?: string, call?: string) {
  return id
    ? { 'X-Studio-Membership': id, 'X-Studio-Call': call ?? '' }
    : undefined;
}
export function post<T = void>(
  path: string,
  body: object = {},
  headers?: Record<string, string>
) {
  return request<T>(path, body, headers);
}
export function sendChatMessage(
  run: string,
  text: string,
  membership?: string
) {
  return post(
    base + '/broadcast/' + run + '/messages',
    { text },
    guestHeaders(membership)
  );
}
export function reportPresence(id: string, run: string, active: boolean) {
  return post('/api/presence', { id, run, active });
}
export function listen<T>(
  part: 'broadcast' | 'messages',
  update: (value: T) => void,
  offline: () => void,
  run?: string
) {
  const path =
    part === 'messages' ? base + '/broadcast/' + run + '/messages' : base;
  return subscribe(
    part === 'messages' ? path : path + '/broadcast',
    path + '/events',
    update,
    offline
  );
}
