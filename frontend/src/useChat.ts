import { useState, useRef, useEffect } from 'react';
import { t } from './language';
import { names } from './roles';
import { listen, sendChatMessage } from './api';

type Message = {
  id: number;
  role: keyof typeof names;
  text: string;
  authorId?: string;
  name?: string;
};
export function useChat(run: string, membership?: string) {
  const [items, setItems] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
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
    if (log.current && follow.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [last]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await sendChatMessage(run, text, membership);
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
  function onScroll() {
    const element = log.current;
    if (element)
      follow.current =
        element.scrollHeight - element.scrollTop - element.clientHeight < 80;
  }
  return { items, text, setText, offline, busy, error, log, onScroll, send };
}
