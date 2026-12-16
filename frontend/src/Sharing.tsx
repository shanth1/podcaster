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
type Props = {
  busy: boolean;
  execute: (task: () => Promise<void>) => Promise<void>;
  close: () => Promise<void>;
  joined: boolean;
  active: boolean;
};

export function Sharing({ busy, execute, close, joined, active }: Props) {
  const [access, setAccess] = useState<Access>();
  const [guest, setGuest] = useState<Offer>();
  const [pass, setPass] = useState<Offer>();
  const [panel, setPanel] = useState<'guest' | 'viewer'>();
  const [copied, setCopied] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (panel !== 'guest' || !guest) return;
    let active = true;
    const timer = window.setInterval(() => {
      void request<Access>('/api/studio/sharing')
        .then((data) => {
          if (active && !data.guestPending) {
            setGuest(undefined);
            setPanel(undefined);
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [panel, guest]);
  useEffect(() => {
    if (!panel) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [panel]);
  const isGuest = panel === 'guest';
  const offer = isGuest ? guest : pass;
  const url =
    location.origin +
    (isGuest ? '/guest' : '/watch') +
    (offer ? '#' + offer.code : '');
  const seconds = offer
    ? Math.max(0, Math.ceil((Date.parse(offer.expires) - now) / 1000))
    : 0;

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(''), 2400);
    } catch {
      window.prompt(t('Скопируйте ссылку', 'Copy link'), value);
    }
  }
  async function invite() {
    const next = await post<Offer>('/api/studio/invite');
    setGuest(next);
    setNow(Date.now());
    setPanel('guest');
    await copy(location.origin + '/guest#' + next.code);
  }
  async function viewers(mode: 'public' | 'private' | 'invite') {
    const next = await post<Offer | undefined>('/api/studio/viewers', { mode });
    setPass(next);
    setNow(Date.now());
    setAccess(
      (old) =>
        old && { ...old, public: mode === 'public', hasPass: mode === 'invite' }
    );
  }
  return (
    <>
      <div className="links">
        <Action
          variant="secondary"
          disabled={busy}
          onClick={() => (guest ? setPanel('guest') : execute(invite))}
        >
          {guest
            ? t('Приглашение гостя', 'Guest invitation')
            : t('Пригласить гостя', 'Invite guest')}
        </Action>
        <Action
          variant="secondary"
          disabled={busy}
          onClick={() =>
            execute(async () => {
              setAccess(await request<Access>('/api/studio/sharing'));
              setPanel('viewer');
            })
          }
        >
          {t('Доступ зрителей', 'Viewer access')}
        </Action>
        {!active && (guest || joined) && (
          <Action
            variant="secondary"
            disabled={busy}
            onClick={() =>
              execute(async () => {
                await close();
                setGuest(undefined);
                setPanel(undefined);
              })
            }
          >
            {t('Завершить звонок', 'End call')}
          </Action>
        )}
      </div>
      {panel && (
        <section className="shareBox">
          <h2>
            {isGuest
              ? t('Приглашение гостя', 'Guest invitation')
              : t('Доступ зрителей', 'Viewer access')}
            <Action variant="quiet" onClick={() => setPanel(undefined)}>
              {t('Скрыть', 'Hide')}
            </Action>
          </h2>
          {!isGuest && access && (
            <>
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
                    onClick={() =>
                      execute(() =>
                        viewers(access.public ? 'private' : 'public')
                      )
                    }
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
                      {pass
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
                      {t('Отозвать доступ', 'Revoke access')}
                    </Action>
                  )}
                </div>
              )}
            </>
          )}
          {(offer ? seconds > 0 : !isGuest && access?.public) && (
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
                      {isGuest
                        ? t('Один вход', 'One use')
                        : t('Вход зрителей', 'Viewer entry')}{' '}
                      · {Math.floor(seconds / 60)}:
                      {String(seconds % 60).padStart(2, '0')}
                    </p>
                  </>
                )}
                <p className="hint">{url.split('#')[0]}</p>
                <Action variant="secondary" onClick={() => copy(url)}>
                  {copied === url
                    ? t('Скопировано', 'Copied')
                    : t('Скопировать ссылку', 'Copy link')}
                </Action>
              </div>
            </div>
          )}
          {offer && seconds === 0 && (
            <p>{t('Время входа истекло.', 'Invitation expired.')}</p>
          )}
          {isGuest && (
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
                    setPanel(undefined);
                  })
                }
              >
                {t('Отозвать приглашение', 'Revoke invitation')}
              </Action>
            </div>
          )}
        </section>
      )}
    </>
  );
}
