import { useRef, useState } from 'react';
import type { AppData, Language, Theme } from '../types';
import { t } from '../i18n';
import { exportJson, importJson, updateSettings } from '../data/store';

interface Props {
  data: AppData;
}

export default function SettingsView({ data }: Props) {
  const lang = data.settings.language;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  const download = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `taskmanager-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage('バックアップを書き出しました。');
  };

  const restore = async (file: File) => {
    const text = await file.text();
    if (!window.confirm('現在のデータをバックアップの内容で置き換えます。よろしいですか？')) {
      return;
    }
    const ok = importJson(text);
    setMessage(ok ? '復元しました。' : '復元に失敗しました。JSONの形式を確認してください。');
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
          データはブラウザの localStorage に保存されます。将来 Tauri + SQLite
          へ移行する際は、この JSON 形式を移行用フォーマットとして使えます。
        </p>
      </section>

      <section className="panel">
        <h3>未実装の機能</h3>
        <ul className="plain-list">
          <li>AIプロバイダー接続（タスク分解はローカル簡易分解のみ）</li>
          <li>リマインダーのOS通知（アプリ内通知のみ）</li>
          <li>添付ファイル管理</li>
          <li>右クリックメニュー／ショートカットの拡充</li>
          <li>ガントの自動再スケジュール</li>
          <li>TauriによるWindowsデスクトップアプリ化</li>
        </ul>
      </section>
    </div>
  );
}
