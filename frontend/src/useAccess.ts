import { useEffect, useRef, useState } from 'react';
import { AccessLost, post, request } from './api';
import { t } from './language';

type Overview = {
  Owner: boolean;
  Current: string;
  Revision: number;
  Name: string;
  Keys: { ID: string; Label: string; Last: string }[];
  Grants: {
    ID: string;
    Name: string;
    Until: string;
    InviteUntil: string | null;
  }[];
  Sessions: {
    ID: string;
    Person: string;
    Browser: string;
    Created: string;
    Until: string;
  }[];
};
type Invitation =
  | { role: 'owner' }
  | { role: 'host'; name: string; until: string };
type Creation = { publicKey: PublicKeyCredentialCreationOptionsJSON };
type Assertion = { publicKey: PublicKeyCredentialRequestOptionsJSON };

async function ceremony(kind: 'register' | 'login' | 'add', input: object) {
  if (
    !window.PublicKeyCredential?.parseCreationOptionsFromJSON ||
    !PublicKeyCredential.parseRequestOptionsFromJSON
  )
    throw new Error(
      t(
        'Для ключей доступа нужен современный браузер с поддержкой WebAuthn.',
        'Use a current browser with WebAuthn support.'
      )
    );
  const begin = '/api/access/begin',
    finish = '/api/access/finish';
  async function create(options: Creation) {
    const key = await navigator.credentials.create({
      publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(
        options.publicKey
      ),
    });
    if (!(key instanceof PublicKeyCredential))
      throw new Error(t('Ключ не создан.', 'No key created.'));
    await post(finish, key.toJSON());
  }
  if (kind === 'register')
    return create(await post<Creation>(begin, { kind, ...input }));
  const options = await post<Assertion>(begin, { kind, ...input });
  const key = await navigator.credentials.get({
    publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(
      options.publicKey
    ),
  });
  if (!(key instanceof PublicKeyCredential))
    throw new Error(t('Вход отменён.', 'Sign-in cancelled.'));
  if (kind === 'add') return create(await post<Creation>(finish, key.toJSON()));
  await post(finish, key.toJSON());
}

export function useAccess(session?: string) {
  const [invite, setInvite] = useState(() =>
    location.hash.startsWith('#register=') && location.pathname === '/studio'
      ? location.hash.slice(10)
      : ''
  );
  const [preview, setPreview] = useState<{
    token: string;
    info?: Invitation;
    error?: string;
  }>();
  const current = preview?.token === invite ? preview : undefined;
  useEffect(() => {
    if (!invite) return;
    let active = true;
    void post<Invitation>('/api/access/begin', {
      kind: 'preview',
      invite,
    }).then(
      (info) => {
        if (active) setPreview({ token: invite, info });
      },
      (e: Error) => {
        if (active) setPreview({ token: invite, error: e.message });
      }
    );
    return () => {
      active = false;
    };
  }, [invite]);
  const [data, setData] = useState<Overview>();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    function read() {
      if (
        location.pathname === '/studio' &&
        location.hash.startsWith('#register=')
      ) {
        setInvite(location.hash.slice(10));
        history.replaceState(null, '', location.pathname);
      }
    }
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  async function refresh() {
    const v = await request<Overview>('/api/access');
    if (v.Current !== session) {
      location.reload();
      return;
    }
    setData(v);
  }
  async function run(fn: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      if (e instanceof AccessLost) {
        location.reload();
        return;
      }
      setError(
        e instanceof DOMException
          ? t(
              'Действие отменено или ключ недоступен. Повторите попытку.',
              'Cancelled or key unavailable. Try again.'
            )
          : e instanceof Error
            ? e.message
            : t('Ошибка доступа', 'Access error')
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return {
    data,
    link,
    error,
    busy,
    invite,
    invitation: current?.info,
    previewError: current?.error,
    cancel: () => {
      setPreview(undefined);
      setInvite('');
      setError('');
    },
    open: () =>
      run(async () => {
        setLink('');
        await refresh();
      }),
    close: () => {
      setLink('');
      setError('');
      setData(undefined);
    },
    login: (remember: boolean, label: string) =>
      run(async () => {
        await ceremony(invite ? 'register' : 'login', {
          invite,
          remember,
          label,
        });
        location.replace('/studio');
      }),
    add: (label: string) =>
      run(async () => {
        await ceremony('add', { label });
        await refresh();
      }),
    manage: (action: string, id = '', fields: object = {}) =>
      run(async () => {
        const result = await post<{ link: string; logout: boolean }>(
          '/api/access/manage',
          { action, id, revision: data?.Revision, ...fields }
        );
        if (result.logout) {
          location.replace('/studio');
          return;
        }
        setLink(result.link);
        await refresh();
      }),
  };
}
