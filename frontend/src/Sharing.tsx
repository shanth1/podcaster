import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Action, IconAction, Segments } from './signaliki/controls';
import { Stack, Cluster } from './signaliki/surface';
import type { Offer, Sharing } from './api';
import type { useStation } from './useStation';
import { t } from './language';

type AccessProps = {
  busy: boolean;
  sharing: Sharing;
  share: ReturnType<typeof useStation>['share'];
};

function invitationURL(path: string, offer?: Offer) {
  return location.origin + path + (offer ? '#' + offer.code : '');
}

async function copy(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    window.prompt(t('Скопируйте ссылку', 'Copy link'), url);
    return false;
  }
}

function Invitation({
  path,
  offer,
  revoke,
  busy,
  initiallyCopied = false,
}: {
  path: string;
  offer?: Offer;
  revoke?: () => void;
  busy: boolean;
  initiallyCopied?: boolean;
}) {
  const [copied, setCopied] = useState(initiallyCopied);
  const [now, setNow] = useState(Date.now);
  const expires = offer?.expires;
  useEffect(() => {
    if (!expires) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expires]);
  const seconds = offer
    ? Math.ceil((Date.parse(offer.expires) - now) / 1000)
    : 0;
  if (offer && seconds <= 0)
    return <p role="status">{t('Срок истёк', 'Expired')}</p>;
  const url = invitationURL(path, offer);
  return (
    <Cluster className="shareContent" gap="md">
      <QRCodeSVG
        value={url}
        size={132}
        marginSize={4}
        title={t('QR-код приглашения', 'Invitation QR code')}
      />
      <Stack gap="sm">
        {offer && (
          <>
            <strong className="pin">
              {offer.pin.slice(0, 4)} {offer.pin.slice(4)}
            </strong>
            <span className="sl-meta">
              {path === '/guest'
                ? t('Один вход', 'One entry')
                : t('Вход зрителей', 'Viewer entry')}{' '}
              · {Math.floor(seconds / 60)}:
              {String(seconds % 60).padStart(2, '0')}
            </span>
          </>
        )}
        <Cluster>
          <IconAction
            icon={copied ? 'check' : 'copy'}
            label={
              copied
                ? t('Скопировано', 'Copied')
                : t('Скопировать ссылку', 'Copy link')
            }
            onClick={() => void copy(url).then(setCopied)}
          />
          {revoke && (
            <Action variant="quiet" disabled={busy} onClick={revoke}>
              {t('Отозвать ссылку', 'Revoke link')}
            </Action>
          )}
        </Cluster>
      </Stack>
    </Cluster>
  );
}

export function GuestSharing({
  busy,
  sharing: { call },
  share,
  close,
  joined,
  active,
}: AccessProps & { close: () => void; joined: boolean; active: boolean }) {
  const [selected, select] = useState('');
  const [copied, setCopied] = useState('');
  const full = call.guests.length + call.invitations.length >= call.capacity;
  async function invite() {
    const next = await share('invite');
    const offer = next?.call.invitations.find(
      (item) => !call.invitations.some((previous) => previous.id === item.id)
    );
    if (!offer) return;
    if (await copy(invitationURL('/guest', offer))) setCopied(offer.id);
    select(offer.id);
  }
  return (
    <Stack className="sharing" gap="sm">
      <Cluster className="links" justify="between">
        <Action variant="secondary" disabled={busy || full} onClick={invite}>
          {t('Пригласить гостя', 'Invite guest')}
        </Action>
        <span className="sl-meta">
          {t('Гости', 'Guests')} · {call.guests.length}/{call.capacity}
        </span>
      </Cluster>
      {call.guests.map((guest) => (
        <Cluster key={guest.id} justify="between" data-membership={guest.id}>
          <span>
            {t('Гость', 'Guest')} {guest.name}
          </span>
          <Action
            variant="quiet"
            className="danger"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  t(
                    `Отключить гостя ${guest.name} и отозвать доступ?`,
                    `Disconnect guest ${guest.name} and revoke access?`
                  )
                )
              )
                void share('kick', { id: guest.id });
            }}
          >
            {t('Отключить', 'Disconnect')}
          </Action>
        </Cluster>
      ))}
      {call.invitations.map((offer) => (
        <Stack key={offer.id} className="shareBox" gap="xs">
          <Cluster justify="between">
            <span>
              {t('Приглашение', 'Invitation')} · {offer.pin.slice(-4)}
            </span>
            <Action
              variant="quiet"
              aria-expanded={selected === offer.id}
              aria-controls={'invite-' + offer.id}
              onClick={() => select(selected === offer.id ? '' : offer.id)}
            >
              {selected === offer.id
                ? t('Скрыть', 'Hide')
                : t('Показать', 'Show')}
            </Action>
          </Cluster>
          <div id={'invite-' + offer.id} hidden={selected !== offer.id}>
            {selected === offer.id && (
              <Invitation
                path="/guest"
                offer={offer}
                initiallyCopied={copied === offer.id}
                busy={busy}
                revoke={() => void share('revoke', { id: offer.id })}
              />
            )}
          </div>
        </Stack>
      ))}
      {!active && (joined || call.guests.length > 0) && (
        <Action
          variant="quiet"
          className="danger"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                t(
                  'Завершить звонок и отозвать вход всех гостей?',
                  'End the call and revoke all guest access?'
                )
              )
            )
              close();
          }}
        >
          {t('Завершить звонок для всех', 'End call for everyone')}
        </Action>
      )}
    </Stack>
  );
}

export function ViewerAccess({
  busy,
  sharing: { viewers, permanentKey },
  share,
}: AccessProps) {
  const [open, setOpen] = useState(false);
  const byCode = viewers.mode === 'code';
  const offer = viewers.invitation;
  return (
    <Stack className="links" gap="sm">
      <Action
        variant="secondary"
        aria-expanded={open}
        aria-controls="viewer-access"
        onClick={() => setOpen(!open)}
      >
        {t('Доступ зрителей', 'Viewer access')} ·{' '}
        {byCode ? t('По коду', 'By code') : t('Открыт', 'Open')}
      </Action>
      <div hidden={!open} id="viewer-access">
        <Stack className="shareBox">
          <Segments
            label={t('Режим доступа', 'Access mode')}
            value={viewers.mode}
            disabled={busy}
            options={[
              { value: 'open', label: t('Открыт', 'Open') },
              { value: 'code', label: t('По коду', 'By code') },
            ]}
            onChange={(mode) => {
              if (mode !== viewers.mode) void share('viewers', { mode });
            }}
          />
          {byCode ? (
            <>
              {!offer && !permanentKey && (
                <p>
                  {t(
                    'Создайте код для новых зрителей.',
                    'Create a code for new viewers.'
                  )}
                </p>
              )}
              {offer && (
                <Invitation
                  key={offer.id}
                  path="/watch"
                  busy={busy}
                  offer={offer}
                  revoke={() =>
                    void share('viewers/revoke', { sessions: false })
                  }
                />
              )}
              <Action
                variant="secondary"
                disabled={busy}
                onClick={() => void share('viewers/invite')}
              >
                {offer
                  ? t('Новая ссылка', 'New link')
                  : t('Создать приглашение', 'Create invitation')}
              </Action>
              {viewers.sessions > 0 && (
                <Action
                  variant="quiet"
                  className="danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        t(
                          'Отозвать ссылку и все временные доступы зрителей? Постоянный ключ останется действителен.',
                          'Revoke the link and all temporary viewer passes? The permanent key remains valid.'
                        )
                      )
                    )
                      void share('viewers/revoke', { sessions: true });
                  }}
                >
                  {t(
                    'Отозвать все временные доступы',
                    'Revoke all temporary passes'
                  )}
                </Action>
              )}
            </>
          ) : (
            <Invitation path="/watch" busy={busy} />
          )}
        </Stack>
      </div>
    </Stack>
  );
}
