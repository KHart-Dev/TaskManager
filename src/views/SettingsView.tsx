import { useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import type { AppData, Language, Theme } from '../types';
import { t } from '../i18n';
import { exportJson, importJson, updateSettings, waitForSave } from '../data/store';
import { notificationPermission } from '../data/notifications';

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
  const permissionLabels = lang === 'ja'
    ? { enabled: '許可', denied: '無効（アプリ内のみ）', browser: 'ブラウザ版（アプリ内のみ）', unavailable: '取得できません（アプリ内のみ）', unconfigured: 'Windows にアプリ別の設定がありません' }
    : { enabled: 'Allowed', denied: 'Disabled (in-app only)', browser: 'Browser (in-app only)', unavailable: 'Unavailable (in-app only)', unconfigured: 'No per-app setting in Windows yet' };

  const download = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lattice-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage('バックアップを書き出しました。');
  };

  const restore = async (file: File) => {
    const text = await file.text();
    if (!window.confirm('現在のデータをバックアップの内容で置き換えます。よろしいですか？')) {
      return;
    }
    if (!importJson(text)) {
      setMessage('復元に失敗しました。JSONの形式を確認してください。');
      return;
    }
    setMessage(await waitForSave() ? '復元しました。' : '復元したデータを保存できませんでした。');
  };

  return (
    <div className="view settings">
      <section className="panel">
        <h3>{t(lang, 'settings')}</h3>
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
        <h3>{lang === 'ja' ? '通知権限' : 'Notification permission'}</h3>
        <p role="status">{permission ? permissionLabels[permission] : (lang === 'ja' ? '確認中' : 'Checking')}</p>
      </section>

      <section className="panel">
        <h3>{t(lang, 'backup')}</h3>
        <div className="inline-form">
          <button onClick={download}>{t(lang, 'exportJson')}</button>
          <button onClick={() => fileInputRef.current?.click()}>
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
          {isTauri()
            ? 'データはこの PC の SQLite に保存されます。Web 版の JSON バックアップを復元できます。'
            : 'データはブラウザに保存されます。JSON バックアップは Windows 版に引き継げます。'}
        </p>
      </section>

      <section className="panel">
        <h3>未実装の機能</h3>
        <ul className="plain-list">
          <li>AIプロバイダー接続（タスク分解はローカル簡易分解のみ）</li>
          <li>添付ファイル管理</li>
        </ul>
      </section>
    </div>
  );
}
