import { Action } from './signaliki/controls';
import { t } from './language';
import { useState, useRef, useEffect } from 'react';
import { role, names, base, listen, post } from './api';

type Message = { id: number; role: keyof typeof names; text: string };
export function Chat({ joined, run }: { joined: boolean; run: string }) {
  const [items, setItems] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      listen<Message[]>(
        'messages',
        (next) => {
          setItems(next);
          setOffline(false);
        },
        () => setOffline(true),
        run
      ),
    [run]
  );
  const last = items.at(-1)?.id;
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [last]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await post(base + '/broadcast/' + run + '/messages', {
        text,
        role: role === 'guest' && !joined ? 'viewer' : role,
      });
      setText('');
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('Не удалось отправить сообщение.', 'Message failed.')
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside>
      <h2>
        {t('Чат эфира', 'Live chat')}{' '}
        <span>{offline ? t('Нет связи', 'Offline') : items.length}</span>
      </h2>
      <div className="messages" role="log" ref={log}>
        {!items.length && (
          <p className="muted">
            {t('Начните разговор в чате', 'Start a conversation')}
          </p>
        )}
        {items.map((m) => (
          <p key={m.id}>
            <b className={m.role}>{names[m.role]}</b> {m.text}
          </p>
        ))}
      </div>
      {error && <small role="alert">{error}</small>}
      <form onSubmit={send}>
        <input
          placeholder={t('Сообщение', 'Message')}
          aria-label={t('Сообщение', 'Message')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          readOnly={busy}
        />
        <Action
          variant="primary"
          type="submit"
          disabled={!text.trim() || busy}
          aria-label={t('Отправить', 'Send')}
        >
          ↑
        </Action>
      </form>
    </aside>
  );
}
