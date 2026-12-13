import { useState, useRef, useEffect } from 'react';
import { role, names, base, listen, post } from './api';

type Message = { id: number; role: keyof typeof names; text: string };
export function Chat({ joined }: { joined: boolean }) {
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
        () => setOffline(true)
      ),
    []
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
      await post(base + '/messages', {
        text,
        role: role === 'guest' && !joined ? 'viewer' : role,
      });
      setText('');
    } catch {
      setError('Не удалось отправить сообщение.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside>
      <h2>
        Чат эфира <span>{offline ? 'Нет связи' : items.length}</span>
      </h2>
      <div className="messages" role="log" ref={log}>
        {!items.length && <p className="muted">Начните разговор в чате</p>}
        {items.map((m) => (
          <p key={m.id}>
            <b className={m.role}>{names[m.role]}</b> {m.text}
          </p>
        ))}
      </div>
      {error && <small role="alert">{error}</small>}
      <form onSubmit={send}>
        <input
          placeholder="Сообщение"
          aria-label="Сообщение"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          readOnly={busy}
        />
        <button
          className="primary"
          disabled={!text.trim() || busy}
          aria-label="Отправить"
        >
          ↑
        </button>
      </form>
    </aside>
  );
}
