import { useState } from 'react';
import type { Language } from '../types';
import { localeOf, t, tf } from '../i18n';
import {
  resetPassword,
  signIn,
  signOut,
  signUp,
  syncNow,
  useSyncState,
} from '../data/sync';

interface Props {
  lang: Language;
}

/** 設定画面のアカウント同期セクション。未設定時はその旨だけを表示する。 */
export default function AccountSettings({ lang }: Props) {
  const sync = useSyncState();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  if (sync.status === 'unconfigured') {
    return (
      <section className="panel">
        <h3>{t(lang, 'account')}</h3>
        <p className="muted">{t(lang, 'syncUnconfigured')}</p>
      </section>
    );
  }

  const run = async (action: () => Promise<string | null>, successMessage?: string) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await action();
      if (result === 'confirmEmail') setMessage(t(lang, 'confirmEmailSent'));
      else if (result) setMessage(result);
      else if (successMessage) setMessage(successMessage);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel =
    sync.status === 'syncing'
      ? t(lang, 'syncing')
      : sync.status === 'error'
        ? t(lang, 'syncError')
        : sync.status === 'conflict'
          ? t(lang, 'syncConflictTitle')
          : t(lang, 'syncIdle');

  return (
    <section className="panel">
      <h3>{t(lang, 'account')}</h3>
      {sync.email ? (
        <>
          <p role="status">{tf(lang, 'loggedInAs', { email: sync.email })}</p>
          <p className="muted">
            {statusLabel}
            {' / '}
            {sync.lastSyncedAt
              ? tf(lang, 'lastSyncedAt', {
                  time: new Date(sync.lastSyncedAt).toLocaleString(localeOf(lang)),
                })
              : t(lang, 'neverSynced')}
          </p>
          {sync.errorMessage && <p className="error-box" role="alert">{sync.errorMessage}</p>}
          <div className="inline-form">
            <button disabled={busy || sync.status === 'syncing'} onClick={() => void syncNow()}>
              {t(lang, 'syncNow')}
            </button>
            <button disabled={busy} onClick={() => void run(async () => { await signOut(); return null; })}>
              {t(lang, 'signOut')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">{t(lang, 'syncSignedOutNote')}</p>
          <label>
            {t(lang, 'email')}
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            {t(lang, 'password')}
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="inline-form">
            <button
              disabled={busy || !email || !password}
              onClick={() => void run(() => signIn(email, password))}
            >
              {t(lang, 'signIn')}
            </button>
            <button
              disabled={busy || !email || !password}
              onClick={() => void run(() => signUp(email, password))}
            >
              {t(lang, 'signUp')}
            </button>
            <button
              disabled={busy || !email}
              onClick={() => void run(() => resetPassword(email), t(lang, 'resetPasswordSent'))}
            >
              {t(lang, 'resetPassword')}
            </button>
          </div>
        </>
      )}
      {message && <div className="muted" role="status">{message}</div>}
    </section>
  );
}
