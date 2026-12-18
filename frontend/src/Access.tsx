import { useState, useRef } from 'react';
import { Action, ActionLink, Field, SelectControl } from './signaliki/controls';
import { t } from './language';
import type { useAccess } from './useAccess';

type Access = ReturnType<typeof useAccess>;
const date = (v: string) =>
  new Date(v).toLocaleString(t('ru', 'en'), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

function KeyName() {
  return (
    <Field
      name="label"
      label={t('Название ключа', 'Key name')}
      placeholder={t('Например, личный телефон', 'For example, personal phone')}
      maxLength={40}
    />
  );
}
export function SignIn({ access, status }: { access: Access; status: string }) {
  const { invite, invitation, previewError, busy, error } = access;
  const host = invitation?.role === 'host' ? invitation : undefined;
  const ready = !invite || !!invitation;
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        void access.login(
          form.has('remember'),
          String(form.get('label') ?? '')
        );
      }}
    >
      {host ? (
        <>
          <h2>
            {host.name}
            {t(', вас пригласили вести эфир', ', you’re invited to host')}
          </h2>
          <p>
            {t('Доступ к Рубке до ', 'Studio access until ')}
            <strong>
              <time dateTime={host.until}>{date(host.until)}</time>
            </strong>{' '}
            {t('по вашему времени', 'in your local time')}
          </p>
          <p className="hint">
            {t(
              'Создайте ключ доступа для повторного входа. На этом устройстве вход сохранится до конца допуска, максимум на 30 дней.',
              'Create a passkey to sign in again. This device will stay signed in until access ends, for up to 30 days.'
            )}
          </p>
        </>
      ) : invitation?.role === 'owner' ? (
        <>
          <h2>{t('Ключ владельца', 'Owner passkey')}</h2>
          <p className="hint">
            {t(
              'Ключ действует до отзыва. Используйте только свою ссылку из терминала.',
              'Your passkey stays valid until revoked. Only use your own terminal link.'
            )}
          </p>
          <KeyName />
        </>
      ) : invite ? (
        !previewError && (
          <p role="status">
            {t('Проверяем приглашение…', 'Checking invitation…')}
          </p>
        )
      ) : (
        <p className="hint">
          {t(
            'Используйте ключ на этом устройстве или выберите телефон в окне браузера.',
            'Use a passkey on this device or choose a phone in the browser prompt.'
          )}
        </p>
      )}
      {ready && !host && (
        <label className="remember-browser">
          <input type="checkbox" name="remember" />
          <span>
            {t('Запомнить вход в этом браузере', 'Remember me in this browser')}
            <small>
              {t(
                'До 30 дней. Без отметки — до 12 часов.',
                'Up to 30 days. Otherwise up to 12 hours.'
              )}
            </small>
          </span>
        </label>
      )}
      {(previewError || error || status) && (
        <p role="alert">{previewError || error || status}</p>
      )}
      {ready && (
        <Action type="submit" disabled={busy}>
          {host
            ? t('Создать ключ и войти', 'Create passkey and sign in')
            : invite
              ? t('Создать ключ доступа', 'Create passkey')
              : t('Войти с ключом доступа', 'Sign in with a passkey')}
        </Action>
      )}
      {invite ? (
        <Action variant="quiet" disabled={busy} onClick={access.cancel}>
          {t('Отмена', 'Cancel')}
        </Action>
      ) : (
        <ActionLink href="/guest" variant="secondary">
          {t('Войти гостем по коду', 'Join as guest with a code')}
        </ActionLink>
      )}
    </form>
  );
}

function Grants({ access }: { access: Access }) {
  const { data, busy, manage, link } = access;
  const [period, setPeriod] = useState('7');
  const [copied, setCopied] = useState('');
  return (
    <section className="stack">
      <h3>{t('Временные ведущие', 'Temporary hosts')}</h3>
      <p className="hint">
        {t(
          'Ведущий управляет эфиром, записью, гостями и просмотром. Только владелец выдаёт допуски и удаляет записи.',
          'Hosts control broadcasts, recording, guests and viewing. Only the owner grants access and deletes recordings.'
        )}
      </p>
      {data?.Grants.map((g) => (
        <article key={g.ID}>
          <strong>{g.Name}</strong>
          <p>
            {t('Допуск до ', 'Access until ')}
            {date(g.Until)}
          </p>
          {g.InviteUntil && (
            <p className="hint">
              {t('Ссылка действует до ', 'Redeem by ')}
              {date(g.InviteUntil)}
            </p>
          )}
          <div className="controls">
            <Action
              variant="secondary"
              disabled={busy}
              onClick={() =>
                manage('extend', g.ID, {
                  until: new Date(Date.parse(g.Until) + 7 * 86400000),
                })
              }
            >
              {t('Продлить на неделю', 'Extend by a week')}
            </Action>
            <Action
              variant="quiet"
              className="remove"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    t(
                      'Отозвать допуск и все сессии ведущего ',
                      'Revoke access and all sessions for '
                    ) +
                      g.Name +
                      '?'
                  )
                )
                  void manage('revoke', g.ID);
              }}
            >
              {t('Отозвать', 'Revoke')}
            </Action>
          </div>
        </article>
      ))}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const until =
            period === 'date'
              ? new Date(String(form.get('until')))
              : new Date(Date.now() + Number(period) * 86400000);
          void manage('invite', '', { name: form.get('name'), until });
        }}
      >
        <Field
          name="name"
          label={t('Имя ведущего', 'Host name')}
          required
          maxLength={40}
          pattern=".*\S.*"
        />
        <SelectControl
          label={t('Срок допуска', 'Access duration')}
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          <option value="1">{t('24 часа', '24 hours')}</option>
          <option value="7">{t('7 дней', '7 days')}</option>
          <option value="date">
            {t('До указанной даты', 'Until a specific date')}
          </option>
        </SelectControl>
        {period === 'date' && (
          <Field
            name="until"
            type="datetime-local"
            required
            label={t('До (местное время)', 'Until (local time)')}
          />
        )}
        <Action type="submit" disabled={busy}>
          {t('Пригласить ведущего', 'Invite host')}
        </Action>
      </form>
      {link && (
        <>
          <Field
            label={t('Одноразовая ссылка ведущего', 'Single-use host link')}
            hint={t(
              'Скопируйте сейчас и передайте лично. Ссылка действует до 30 минут в пределах допуска.',
              'Copy now and share privately. Valid for up to 30 minutes within the grant.'
            )}
            value={link}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <Action
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(link);
              } catch {
                window.prompt(t('Скопируйте ссылку', 'Copy link'), link);
              }
            }}
          >
            {copied === link
              ? t('Скопировано', 'Copied')
              : t('Скопировать ссылку', 'Copy link')}
          </Action>
        </>
      )}
    </section>
  );
}

export function AccessPanel({ access }: { access: Access }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, busy, manage, error } = access;
  return (
    <>
      <Action
        variant="secondary"
        onClick={() => {
          dialog.current?.showModal();
          void access.open();
        }}
      >
        {t('Доступ к Рубке', 'Studio access')}
      </Action>
      <dialog
        className="access-dialog"
        ref={dialog}
        aria-labelledby="access-title"
        onClose={access.close}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className="strip">
          <h2 id="access-title">{t('Доступ к Рубке', 'Studio access')}</h2>
          <Action
            disabled={busy}
            variant="quiet"
            onClick={() => dialog.current?.close()}
          >
            {t('Закрыть', 'Close')}
          </Action>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="stack">
          <div className="strip">
            {data && (
              <strong>{data.Owner ? t('Владелец', 'Owner') : data.Name}</strong>
            )}
            <Action
              variant="quiet"
              disabled={busy}
              onClick={() => access.open()}
            >
              {t('Обновить', 'Refresh')}
            </Action>
            <Action
              variant="secondary"
              disabled={busy}
              onClick={() => manage('logout')}
            >
              {t('Выйти из Рубки', 'Sign out')}
            </Action>
          </div>
          {data && (
            <section className="stack">
              <h3>{t('Активные сессии', 'Active sessions')}</h3>
              {data.Sessions.map((s) => (
                <article className="strip" key={s.ID}>
                  <div>
                    <strong>{s.Browser}</strong> ·{' '}
                    {data.Grants.find((g) => g.ID === s.Person)?.Name ??
                      (data.Owner ? t('Владелец', 'Owner') : data.Name)}
                    <p className="hint">
                      {date(s.Created)} — {date(s.Until)}
                    </p>
                  </div>
                  {s.ID === data.Current ? (
                    <span>{t('Это устройство', 'This device')}</span>
                  ) : (
                    <Action
                      variant="quiet"
                      disabled={busy}
                      onClick={() => manage('session', s.ID)}
                    >
                      {t('Завершить сессию', 'End session')}
                    </Action>
                  )}
                </article>
              ))}
              {data.Sessions.some(
                (s) =>
                  s.ID !== data.Current &&
                  s.Person ===
                    data.Sessions.find((x) => x.ID === data.Current)?.Person
              ) && (
                <Action
                  variant="secondary"
                  disabled={busy}
                  onClick={() => manage('others')}
                >
                  {t('Завершить остальные мои сессии', 'End my other sessions')}
                </Action>
              )}
            </section>
          )}
          {data?.Owner && (
            <>
              <section className="stack">
                <h3>{t('Ключи владельца', 'Owner passkeys')}</h3>
                {data.Keys.map((k) => (
                  <article key={k.ID} className="strip">
                    <div>
                      <strong>{k.Label}</strong>
                      <p className="hint">
                        {t('Последнее использование · ', 'Last used · ')}
                        {date(k.Last)}
                      </p>
                    </div>
                    {data.Keys.length > 1 && (
                      <Action
                        variant="quiet"
                        className="remove"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              t(
                                'Отозвать ключ и связанные сессии · ',
                                'Revoke key and related sessions · '
                              ) +
                                k.Label +
                                '?'
                            )
                          )
                            void manage('remove-key', k.ID);
                        }}
                      >
                        {t('Отозвать ключ', 'Revoke key')}
                      </Action>
                    )}
                  </article>
                ))}
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void access.add(
                      String(new FormData(e.currentTarget).get('label'))
                    );
                  }}
                >
                  <KeyName />
                  <p className="hint">
                    {t(
                      'Сначала подтвердите вход действующим ключом, затем создайте новый.',
                      'Verify with an existing passkey first, then create another.'
                    )}
                  </p>
                  <Action variant="secondary" type="submit" disabled={busy}>
                    {t('Добавить ключ', 'Add passkey')}
                  </Action>
                </form>
              </section>
              <Grants access={access} />
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
