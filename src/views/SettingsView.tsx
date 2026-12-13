import { useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import type { AppData, Language, Theme } from '../types';
import { t } from '../i18n';
import { exportJson, importJson, updateSettings, waitForSave } from '../data/store';
import { notificationPermission } from '../data/notifications';
import AccountSettings from '../components/AccountSettings';
import UpdateSettings from '../components/UpdateSettings';
import Icon from '../components/Icon';
import VaultSettings from '../components/VaultSettings';

interface Props {
  data: AppData;
}

export default function SettingsView({ data }: Props) {
  const lang = data.settings.language;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [permission, setPermission] = useState<Awaited<ReturnType<typeof notificationPermission>>>();
  useEffect(() => {
    let active = true;
    const refresh = () => { void notificationPermission().then((state) => { if (active) setPermission(state); }); };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, []);
  const permissionLabels = {
    enabled: t(lang, 'permissionAllowed'),
    denied: t(lang, 'permissionDenied'),
    browser: t(lang, 'permissionBrowser'),
    unavailable: t(lang, 'permissionUnavailable'),
    unconfigured: t(lang, 'permissionUnconfigured'),
  };

  const download = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lattice-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage(t(lang, 'backupExported'));
  };

  const restore = async (file: File) => {
    const text = await file.text();
    if (!window.confirm(t(lang, 'confirmRestore'))) {
      return;
    }
    if (!importJson(text)) {
      setMessage(t(lang, 'restoreFailed'));
      return;
    }
    setMessage(await waitForSave() ? t(lang, 'restored') : t(lang, 'restoreSaveFailed'));
  };

  return (
    <div className="view settings">
      <AccountSettings lang={lang} />

      <UpdateSettings lang={lang} />

      <VaultSettings lang={lang} />

      <section className="panel">
        <h3 className="section-heading"><Icon name="settings" />{t(lang, 'settings')}</h3>
        <label>
          {t(lang, 'theme')}
          <select
            value={data.settings.theme}
            onChange={(e) => updateSettings({ theme: e.target.value as Theme })}
          >
            <option value="light">{t(lang, 'light')}</option>
            <option value="dark">{t(lang, 'dark')}</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={data.settings.autoReschedule !== false}
            onChange={(e) => updateSettings({ autoReschedule: e.target.checked })}
          />
          {t(lang, 'autoReschedule')}
        </label>
        <label>
          {t(lang, 'language')}
          <select
            value={data.settings.language}
            onChange={(e) => updateSettings({ language: e.target.value as Language })}
          >
            <option value="ja">日本語</option>
            <option value="en">English</option>
          </select>
        </label>
      </section>

      <section className="panel">
        <h3 className="section-heading"><Icon name="notifications" />{t(lang, 'notificationPermission')}</h3>
        <p role="status">{permission ? permissionLabels[permission] : t(lang, 'checking')}</p>
      </section>

      <section className="panel">
        <h3 className="section-heading"><Icon name="backup" />{t(lang, 'backup')}</h3>
        <div className="inline-form">
          <button className="btn-with-icon" onClick={download}><Icon name="download" />{t(lang, 'exportJson')}</button>
          <button className="btn-with-icon" onClick={() => fileInputRef.current?.click()}>
            <Icon name="upload" />
            {t(lang, 'importJson')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void restore(file);
              e.target.value = '';
            }}
          />
        </div>
        {message && <div className="muted">{message}</div>}
        <p className="muted small">
          {isTauri() ? t(lang, 'storageNoteDesktop') : t(lang, 'storageNoteWeb')}
        </p>
      </section>

      <section className="panel">
        <h3 className="section-heading"><Icon name="info" />{t(lang, 'notImplemented')}</h3>
        <ul className="plain-list">
          <li>{t(lang, 'aiNotConnected')}</li>
        </ul>
      </section>
    </div>
  );
}
