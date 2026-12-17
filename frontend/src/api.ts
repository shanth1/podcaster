import { subscribe } from '../../backend/internal/station/web/feed.js';
import { t } from './language';

export const role =
  location.pathname === '/studio'
    ? 'host'
    : location.pathname === '/guest'
      ? 'guest'
      : 'viewer';
export const host = role === 'host',
  viewer = role === 'viewer';
export const names = {
  get host() {
    return t('Ведущий', 'Host');
  },
  get guest() {
    return t('Гость', 'Guest');
  },
  get viewer() {
    return t('Зритель', 'Viewer');
  },
};
export type Config = {
  authorized: boolean;
  access: boolean;
  room: string;
  scenes: { id: string; name: string; en: string }[];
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
export type Ticket = { url: string; token: string; call: string };
export type Mix = {
  scene: string;
  host: number;
  guest: number;
  revision: number;
  applied: number;
  fallback: boolean;
};
export type Desk = {
  mix: Mix;
  viewers: number;
  record: string;
  call: string;
  renderer?: 'unknown' | 'unavailable' | 'healthy';
  guestActive?: boolean;
};
export const base = '/api/rooms/' + __SITE__.room;

export class AccessLost extends Error {}
export async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body
      ? {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        }
      : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (data.error === 'access_required')
    throw new AccessLost(t('Доступ завершён.', 'Access ended.'));
  if (!response.ok) {
    const errors: Record<string, string> = {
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
        'Рендер недоступен. Запустите воркер и повторите.',
        'Renderer unavailable. Start the worker and try again.'
      ),
      public_access: t(
        'Сначала закройте публичный доступ.',
        'Make viewer access private first.'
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
  return data;
}
export function post<T = void>(path: string, body: object = {}) {
  return request<T>(path, body);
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
