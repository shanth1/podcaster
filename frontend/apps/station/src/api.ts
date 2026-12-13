import { subscribe } from '../../../../internal/station/web/feed.js';

export const role =
  location.pathname === '/studio'
    ? 'host'
    : location.pathname === '/guest'
      ? 'guest'
      : 'viewer';
export const names = { host: 'Ведущий', guest: 'Гость', viewer: 'Зритель' };
export type Run = {
  phase: 'idle' | 'starting' | 'live' | 'stopping' | 'ended' | 'failed';
  runId?: string;
};
export type Ticket = { url: string; token: string; runId: string };
export const base = '/api/rooms/studio';

const errors: Record<string, string> = {
  invalid_key: 'Проверьте ключ студии.',
  invalid_invite:
    'Ссылка недействительна или уже использована. Запросите новую у ведущего.',
  offline: 'Эфир сейчас недоступен.',
  occupied: 'В этой студии уже идёт эфир.',
  stale_run: 'Этот эфир уже завершён.',
  host_required: 'Требуется ключ студии. Обновите страницу и войдите снова.',
  media_unavailable: 'Медиасервер недоступен.',
  invalid_role: 'Нет доступа к этой роли. Перезайдите в комнату.',
};

export async function post<T = void>(
  path: string,
  body: object = {}
): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      errors[data.error] || 'Команда не выполнена. Попробуйте ещё раз.'
    );
  return data;
}

export function listen<T>(
  part: 'broadcast' | 'messages',
  update: (value: T) => void,
  offline: () => void
) {
  const path = base + '/' + part;
  return subscribe(
    path,
    (part === 'broadcast' ? base : path) + '/events',
    update,
    offline
  );
}
