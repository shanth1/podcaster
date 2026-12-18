import { IconAction, Field } from './signaliki/controls';
import { t } from './language';
import { useId } from 'react';
import { names } from './roles';
import { useChat } from './useChat';

export function Chat({
  run,
  membership,
}: {
  run: string;
  membership?: string;
}) {
  const inputID = useId();
  const { items, text, setText, offline, busy, error, log, onScroll, send } =
    useChat(run, membership);
  return (
    <section className="chat" aria-labelledby={inputID + '-heading'}>
      <h2 id={inputID + '-heading'}>
        {t('Чат эфира', 'Live chat')}{' '}
        <span>{offline ? t('Нет связи', 'Offline') : items.length}</span>
      </h2>
      <div className="messages" role="log" ref={log} onScroll={onScroll}>
        {!items.length && (
          <p className="muted">
            {t('Начните разговор в чате', 'Start a conversation')}
          </p>
        )}
        {items.map((m) => (
          <p key={m.id}>
            <b className={m.role}>
              {names[m.role]}
              {m.name ? ' ' + m.name : ''}
            </b>{' '}
            {m.text}
          </p>
        ))}
      </div>
      {error && <small role="alert">{error}</small>}
      <form onSubmit={send}>
        <Field
          label={t('Сообщение', 'Message')}
          id={inputID}
          placeholder={t('Сообщение', 'Message')}
          aria-label={t('Сообщение', 'Message')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          readOnly={busy}
        />
        <IconAction
          icon="send"
          type="submit"
          disabled={!text.trim() || busy}
          label={t('Отправить', 'Send')}
        />
      </form>
    </section>
  );
}
