import { Action } from './signaliki/controls';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { post, request } from './api';
import { t } from './language';

type Offer = { code: string; pin: string; expires: string };
type Access = {
  public: boolean;
  canRestrict: boolean;
  hasPass: boolean;
  guestPending: boolean;
};
type Execute = (task: () => Promise<void>) => Promise<void>;

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    window.prompt(t('Скопируйте ссылку', 'Copy link'), value);
    return false;
  }
}

function useClock(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return [now, setNow] as const;
}

function Invitation({
  offer,
  url,
  now,
  copied,
  onCopy,
  guest,
  publicAccess = false,
}: {
  offer?: Offer;
  url: string;
  now: number;
  copied: boolean;
  onCopy: () => void;
  guest: boolean;
  publicAccess?: boolean;
}) {
  const seconds = offer
    ? Math.max(0, Math.ceil((Date.parse(offer.expires) - now) / 1000))
    : 0;
  return (
    <>
      {(offer ? seconds > 0 : publicAccess) && (
        <div className="shareContent">
          <QRCodeSVG
            value={url}
            size={148}
            marginSize={4}
            title={t('QR-код приглашения', 'Invitation QR code')}
          />
          <div>
            {offer && (
              <>
                <strong className="pin">
                  {offer.pin.slice(0, 4)} {offer.pin.slice(4)}
                </strong>
                <p>
                  {guest
                    ? t('Один вход', 'One use')
                    : t('Вход зрителей', 'Viewer entry')}{' '}
                  · {Math.floor(seconds / 60)}:
                  {String(seconds % 60).padStart(2, '0')}
                </p>
              </>
            )}
            <p className="hint">{url.split('#')[0]}</p>
            <Action variant="secondary" onClick={onCopy}>
              {copied
                ? t('Скопировано', 'Copied')
                : t('Скопировать ссылку', 'Copy link')}
            </Action>
          </div>
        </div>
      )}
      {offer && seconds === 0 && (
        <p>{t('Время входа истекло.', 'Invitation expired.')}</p>
      )}
    </>
  );
}

export function GuestSharing({
  busy,
  execute,
  close,
  joined,
  guestActive,
  active,
}: {
  busy: boolean;
  execute: Execute;
  close: () => Promise<void>;
  joined: boolean;
  guestActive: boolean;
  active: boolean;
}) {
  const [guest, setGuest] = useState<Offer>();
  const [panel, setPanel] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useClock(panel);
  const url = location.origin + '/guest' + (guest ? '#' + guest.code : '');

  useEffect(() => {
    if (!panel || !guest) return;
    let current = true;
    const timer = window.setInterval(() => {
      void request<Access>('/api/studio/sharing')
        .then((data) => {
          if (current && !data.guestPending) {
            setGuest(undefined);
            setPanel(false);
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [panel, guest]);

  async function invite() {
    const next = await post<Offer>('/api/studio/invite');
    setGuest(next);
    setNow(Date.now());
    setPanel(true);
    setCopied(await copy(location.origin + '/guest#' + next.code));
  }

  return (
    <>
      <div className="links">
        <Action
          variant="secondary"
          disabled={busy}
          onClick={() => (guest ? setPanel(true) : execute(invite))}
        >
          {guest
            ? t('Приглашение гостя', 'Guest invitation')
            : t('Пригласить гостя', 'Invite guest')}
        </Action>
        {!active && (joined || guestActive) && (
          <Action
            variant="quiet"
            className="danger"
            disabled={busy}
            onClick={() => {
              if (
                !window.confirm(
                  t(
                    'Завершить звонок для всех участников и отозвать вход гостя? Доступ зрителей не изменится.',
                    'End the call for everyone and revoke guest entry? Viewer access will not change.'
                  )
                )
              )
                return;
              void execute(async () => {
                await close();
                setGuest(undefined);
                setPanel(false);
              });
            }}
          >
            {t('Завершить звонок для всех', 'End call for everyone')}
          </Action>
        )}
      </div>
      {panel && (
        <section className="shareBox">
          <h2>
            {t('Приглашение гостя', 'Guest invitation')}
            <Action variant="quiet" onClick={() => setPanel(false)}>
              {t('Скрыть', 'Hide')}
            </Action>
          </h2>
          {guest && (
            <Invitation
              offer={guest}
              url={url}
              now={now}
              copied={copied}
              guest
              onCopy={() => {
                void copy(url).then(setCopied);
              }}
            />
          )}
          <div className="controls">
            <Action
              variant="secondary"
              disabled={busy}
              onClick={() => execute(invite)}
            >
              {t('Новый код', 'New code')}
            </Action>
            <Action
              variant="secondary"
              disabled={busy}
              onClick={() =>
                execute(async () => {
                  await post('/api/studio/revoke');
                  setGuest(undefined);
                  setPanel(false);
                })
              }
            >
              {t('Отозвать приглашение', 'Revoke invitation')}
            </Action>
          </div>
        </section>
      )}
    </>
  );
}

export function ViewerAccess({ busy, execute }: { busy: boolean; execute: Execute }) {
  const [access, setAccess] = useState<Access>();
  const [pass, setPass] = useState<Offer>();
  const [panel, setPanel] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useClock(panel);
  const url = location.origin + '/watch' + (pass ? '#' + pass.code : '');

  async function viewers(mode: 'public' | 'private' | 'invite') {
    if (
      mode === 'public' &&
      access?.hasPass &&
      !window.confirm(
        t(
          'Открыть просмотр всем и отозвать временное приглашение зрителей?',
          'Make viewing public and revoke the temporary viewer invitation?'
        )
      )
    )
      return;
    const next = await post<Offer | undefined>('/api/studio/viewers', { mode });
    setCopied(false);
    setPass(next);
    setNow(Date.now());
    setAccess(await request<Access>('/api/studio/sharing'));
  }

  return (
    <>
      <div className="links">
        <Action
          variant="secondary"
          disabled={busy}
          onClick={() =>
            execute(async () => {
              setAccess(await request<Access>('/api/studio/sharing'));
              setPanel(true);
            })
          }
        >
          {t('Доступ зрителей', 'Viewer access')}
        </Action>
      </div>
      {panel && access && (
        <section className="shareBox">
          <h2>
            {t('Доступ зрителей', 'Viewer access')}
            <Action variant="quiet" onClick={() => setPanel(false)}>
              {t('Скрыть', 'Hide')}
            </Action>
          </h2>
          <p>
            {access.public
              ? __CHAT__
                ? t(
                    'Любой, у кого есть адрес, может смотреть эфир и писать в чат.',
                    'Anyone with the URL can watch and chat.'
                  )
                : t(
                    'Любой, у кого есть адрес, может смотреть эфир.',
                    'Anyone with the URL can watch.'
                  )
              : t(
                  'Просмотр по ключу или временному приглашению.',
                  'A key or an invitation is required.'
                )}
          </p>
          {access.canRestrict && (
            <div className="controls">
              <Action
                variant="secondary"
                disabled={busy}
                onClick={() => execute(() => viewers(access.public ? 'private' : 'public'))}
              >
                {access.public
                  ? t('Закрыть доступ', 'Make private')
                  : t('Открыть всем', 'Make public')}
              </Action>
              {!access.public && (
                <Action
                  variant="secondary"
                  disabled={busy}
                  onClick={() => execute(() => viewers('invite'))}
                >
                  {access.hasPass
                    ? t('Заменить приглашение', 'Replace invitation')
                    : t('Создать приглашение', 'Create invitation')}
                </Action>
              )}
              {access.hasPass && (
                <Action
                  variant="secondary"
                  disabled={busy}
                  onClick={() => execute(() => viewers('private'))}
                >
                  {t('Отозвать временное приглашение', 'Revoke temporary invitation')}
                </Action>
              )}
            </div>
          )}
          <Invitation
            offer={pass}
            url={url}
            now={now}
            copied={copied}
            guest={false}
            publicAccess={access.public}
            onCopy={() => {
              void copy(url).then(setCopied);
            }}
          />
        </section>
      )}
    </>
  );
}
