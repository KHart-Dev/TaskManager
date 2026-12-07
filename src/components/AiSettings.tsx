import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { clearAiSettings, endpoints, providerLabels, readAiSettings, saveAiSettings, testAiConnection,
  type Provider, type ProviderSettings, type PublicAiSettings } from '../data/ai';
import type { Language } from '../types';
import PasswordInput from './PasswordInput';

const defaults: ProviderSettings = { provider: 'openai', model: '', endpoint: endpoints.openai };

export default function AiSettings({ lang }: { lang: Language }) {
  const ja = lang === 'ja';
  const desktop = isTauri();
  const [draft, setDraft] = useState(defaults);
  const [saved, setSaved] = useState<PublicAiSettings | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(desktop);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void readAiSettings().then((value) => {
      if (!active) return;
      setSaved(value);
      if (value) setDraft(value.settings);
    }).catch((cause: unknown) => {
      if (active) setError(String(cause));
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [desktop]);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { await operation(); }
    catch (cause) { setError(String(cause)); }
    finally { setBusy(false); }
  };
  const clean = !apiKey && saved && saved.settings.model === draft.model &&
    saved.settings.endpoint === draft.endpoint && saved.settings.provider === draft.provider;

  return (
    <section className="panel">
      <h3>{ja ? 'AI プロバイダー' : 'AI provider'}</h3>
      {!desktop ? (
        <p>{ja ? 'AI 接続設定は Windows 版で利用できます。Web 版では簡易分解を使えます。'
          : 'Provider settings are available on Windows. The web app supports local breakdown.'}</p>
      ) : (
        <>
          <fieldset disabled={busy}>
            <label>{ja ? 'プロバイダー' : 'Provider'}
              <select value={draft.provider} onChange={(e) => {
                const provider = e.target.value as Provider;
                setDraft({ provider, model: '', endpoint: endpoints[provider] });
                setApiKey('');
              }}>
                {Object.entries(providerLabels).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            <label>{ja ? 'モデル名' : 'Model'}
              <input value={draft.model} maxLength={200} onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
            </label>
            {draft.provider === 'ollama' ? (
              <label>{ja ? 'ローカル接続先' : 'Local endpoint'}
                <input value={draft.endpoint} onChange={(e) => setDraft({ ...draft, endpoint: e.target.value })} />
              </label>
            ) : (
              <label>API {ja ? 'キー' : 'key'}
                <PasswordInput autoComplete="off" spellCheck={false} maxLength={2048}
                  value={apiKey} onChange={(e) => setApiKey(e.target.value)}
                  placeholder={saved?.hasKey && saved.settings.provider === draft.provider
                    ? (ja ? '空欄なら保存済みキーを使用' : 'Leave blank to keep the saved key') : undefined} />
              </label>
            )}
            <div className="inline-form">
              <button disabled={!draft.model.trim()} onClick={() => void run(async () => {
                const value = await saveAiSettings(draft, apiKey);
                setSaved(value);
                setDraft(value.settings);
                setApiKey('');
                setMessage(ja ? '設定を保存しました。' : 'Settings saved.');
              })}>{ja ? '設定を保存' : 'Save settings'}</button>
              <button disabled={!saved} onClick={() => void run(async () => {
                await clearAiSettings();
                setSaved(null);
                setDraft(defaults);
                setApiKey('');
                setMessage(ja ? '設定を削除しました。' : 'Settings cleared.');
              })}>{ja ? '設定を削除' : 'Clear settings'}</button>
            </div>
          </fieldset>
          {clean && (
            <div>
              <p className="muted small">{saved.settings.endpoint} · {saved.settings.model}</p>
              <p>{ja ? '接続テストでは「Connection test」と「Reply with OK.」を送信します。クラウド API では料金が発生する場合があります。'
                : 'The connection test sends “Connection test” and “Reply with OK.” Cloud API charges may apply.'}</p>
              <button disabled={busy} onClick={() => void run(async () => {
                await testAiConnection(saved.settings);
                setMessage(ja ? '接続テストに成功しました。' : 'Connection test succeeded.');
              })}>{ja ? '送信して接続テスト' : 'Send test request'}</button>
            </div>
          )}
          {message && <p role="status">{message}</p>}
          {error && <p role="alert" className="error-box">{error}</p>}
        </>
      )}
    </section>
  );
}
