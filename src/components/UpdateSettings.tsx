import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import type { Language } from '../types';
import { t, tf } from '../i18n';
import Icon from './Icon';
import {
  RELEASES_URL,
  appVersion,
  checkForUpdate,
  downloadAndInstall,
  restartApp,
  useUpdateState,
} from '../data/updater';

interface Props {
  lang: Language;
}

export default function UpdateSettings({ lang }: Props) {
  const state = useUpdateState();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void appVersion().then(setVersion);
  }, []);

  return (
    <section className="panel">
      <h3 className="section-heading"><Icon name="system_update" />{t(lang, 'update')}</h3>
      {!isTauri() ? (
        <p className="muted">{t(lang, 'updateWindowsOnly')}</p>
      ) : (
        <>
          <p role="status">
            {version ? tf(lang, 'currentVersion', { version }) : t(lang, 'checking')}
          </p>
          {state.phase === 'upToDate' && <p className="muted">{t(lang, 'updateUpToDate')}</p>}
          {state.phase === 'available' && (
            <div>
              <p>{tf(lang, 'updateAvailable', { version: state.version })}</p>
              {state.notes && <pre className="update-notes">{state.notes}</pre>}
            </div>
          )}
          {state.phase === 'downloading' && (
            <p role="status">
              {state.percent === null
                ? t(lang, 'updateDownloading')
                : tf(lang, 'updateDownloadingPercent', { percent: String(state.percent) })}
            </p>
          )}
          {state.phase === 'readyToRestart' && (
            <p>{tf(lang, 'updateReadyToRestart', { version: state.version })}</p>
          )}
          {state.phase === 'error' && (
            <p className="error-box" role="alert">
              {tf(lang, 'updateError', { message: state.message })}{' '}
              <a href={RELEASES_URL} target="_blank" rel="noreferrer">{t(lang, 'updateOpenReleases')}</a>
            </p>
          )}
          <div className="inline-form">
            {state.phase === 'available' ? (
              <button
                className="btn-with-icon"
                onClick={() => {
                  if (window.confirm(tf(lang, 'confirmUpdate', { version: state.version }))) {
                    void downloadAndInstall();
                  }
                }}
              >
                <Icon name="download" />{t(lang, 'updateInstall')}
              </button>
            ) : state.phase === 'readyToRestart' ? (
              <button className="btn-with-icon" onClick={() => void restartApp()}>
                <Icon name="restart_alt" />{t(lang, 'updateRestart')}
              </button>
            ) : (
              <button
                className="btn-with-icon"
                disabled={state.phase === 'checking' || state.phase === 'downloading'}
                onClick={() => void checkForUpdate()}
              >
                <Icon name="sync" />
                {state.phase === 'checking' ? t(lang, 'updateChecking') : t(lang, 'updateCheck')}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
