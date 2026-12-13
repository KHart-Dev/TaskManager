import Icon from './Icon';
import PasswordInput from './PasswordInput';
import { useState } from 'react';
import type { Language } from '../types';
import { localeOf, t, tf } from '../i18n';
import {
  resetPassword,
  resendConfirmation,
  signIn,
  signOut,
  signUp,
  syncNow,
  useSyncState,
  autoLoginEnabled,
  setAutoLogin,
  ACCOUNT_CHOICE_KEY,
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
  const [autoLogin, setAutoLoginState] = useState(autoLoginEnabled);

  if (sync.status === 'localOnly') {
    return (
      <section className="panel account-panel">
        <h3 className="section-heading"><Icon name="account_circle" size={22} />{t(lang, 'account')}</h3>
        <p className="muted">{lang === 'ja'
          ? 'Vault と連携したデータはこの端末に保存され、アカウント同期は停止しています。'
          : 'Vault-linked data is stored on this device. Account sync is paused.'}</p>
      </section>
    );
  }

  if (sync.status === 'unconfigured') {
    return (
      <section className="panel account-panel">
        <h3 className="section-heading"><Icon name="account_circle" size={22} />{t(lang, 'account')}</h3>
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
      if (!result) {
        try { localStorage.setItem(ACCOUNT_CHOICE_KEY, 'account'); } catch { /* noop */ }
      }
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
    <section className="panel account-panel">
      <h3 className="section-heading"><Icon name="account_circle" size={22} />{t(lang, 'account')}</h3>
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
            <button className="btn-with-icon" disabled={busy || sync.status === 'syncing'} onClick={() => void syncNow()}>
              <Icon name="sync" />
              {t(lang, 'syncNow')}
            </button>
            <button className="btn-with-icon" disabled={busy} onClick={() => void run(async () => { await signOut(); return null; })}>
              <Icon name="logout" />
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
            <PasswordInput
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={autoLogin}
              onChange={(e) => {
                setAutoLoginState(e.target.checked);
                setAutoLogin(e.target.checked);
              }}
            />
            {lang === 'ja' ? '次回もこのアカウントで自動ログインする' : 'Stay signed in on this device'}
          </label>
          <div className="inline-form">
            <button
              className="btn-with-icon"
              disabled={busy || !email || !password}
              onClick={() => void run(() => signIn(email, password))}
            >
              <Icon name="login" />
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
            <button
              disabled={busy || !email}
              onClick={() => void run(() => resendConfirmation(email), t(lang, 'confirmEmailSent'))}
            >
              {t(lang, 'resendConfirmation')}
            </button>
          </div>
        </>
      )}
      {message && <div className="muted" role="status">{message}</div>}
    </section>
  );
}
