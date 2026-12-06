import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { t } from '../i18n';
import type { Language, Task } from '../types';
import { createSubtasksBulk, decomposeLocally, type DecompositionItem } from '../data/store';
import { providerLabels, readAiSettings, requestSubtasks, type ProviderSettings, type TaskPrompt } from '../data/ai';

export default function TaskDecomposition({ task, lang }: { task: Task; lang: Language }) {
  const ja = lang === 'ja';
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<DecompositionItem[] | null>(null);
  const [settings, setSettings] = useState<ProviderSettings>();
  const [pending, setPending] = useState<TaskPrompt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void readAiSettings().then((result) => {
      if (active) setSettings(result?.settings);
    }).catch((cause: unknown) => { if (active) setError(String(cause)); });
    return () => { active = false; };
  }, []);

  const local = () => {
    setError('');
    setPending(null);
    setPreview(decomposeLocally(text.trim() || task.description.trim() || task.title));
  };

  const send = async () => {
    if (!settings || !pending || busy) return;
    setBusy(true);
    setError('');
    setPreview(null);
    setPending(null);
    try { setPreview(await requestSubtasks(settings, pending)); }
    catch (cause) { setError(String(cause)); }
    finally { setBusy(false); }
  };

  return (
    <div className="detail-section">
      <strong>{t(lang, 'decompose')}</strong>
      <textarea rows={4} value={text} placeholder={t(lang, 'decomposePlaceholder')}
        onChange={(e) => { setText(e.target.value); setPending(null); }} />
      <div className="inline-form">
        <button disabled={busy || !(text.trim() || task.description.trim() || task.title.trim())} onClick={local}>
          {ja ? '簡易分解をプレビュー' : 'Preview local breakdown'}
        </button>
        {settings && (
          <button disabled={busy || !task.title.trim()} onClick={() => setPending({
            title: task.title, description: task.description, instructions: text,
          })}>{ja ? 'AI への送信内容を確認' : 'Review AI request'}</button>
        )}
      </div>
      {pending && settings && (
        <div className="panel">
          <p>{providerLabels[settings.provider]} · {settings.model}</p>
          <p className="muted small">{settings.endpoint}</p>
          <label>{ja ? '送信するタスク情報' : 'Task data to send'}
            <textarea readOnly rows={7} value={JSON.stringify(pending, null, 2)} />
          </label>
          {settings.provider !== 'ollama' && (
            <p>{ja ? 'クラウド API に送信され、料金が発生する場合があります。'
              : 'This sends data to a cloud API and may incur charges.'}</p>
          )}
          <div className="inline-form">
            <button onClick={() => void send()}>{ja ? '送信して候補を作成' : 'Send and generate preview'}</button>
            <button onClick={() => setPending(null)}>{ja ? 'キャンセル' : 'Cancel'}</button>
          </div>
        </div>
      )}
      {busy && <p role="status">{ja ? 'AI からの応答を待っています。' : 'Waiting for an AI response.'}</p>}
      {error && <p role="alert" className="error-box">{error} {ja ? '簡易分解を利用できます。' : 'You can use local breakdown.'}</p>}
      {preview && (
        <div className="decompose-preview">
          {preview.length === 0 && <div className="muted">{t(lang, 'noCandidates')}</div>}
          {preview.map((item, i) => (
            <div key={i} className="decompose-item">
              <input value={item.title} aria-label={t(lang, 'title')} onChange={(e) => {
                const title = e.target.value;
                setPreview(preview.map((value, index) => index === i ? { ...value, title } : value));
              }} />
              <span className="muted">{item.estimateHours != null ? `${item.estimateHours}h` : '-'}</span>
              <button className="icon-btn" aria-label={t(lang, 'delete')}
                onClick={() => setPreview(preview.filter((_, index) => index !== i))}>✕</button>
            </div>
          ))}
          {preview.some((item) => item.title.trim()) && (
            <button disabled={busy} onClick={() => {
              createSubtasksBulk(task.id, preview.filter((item) => item.title.trim()));
              setPreview(null);
              setText('');
            }}>{t(lang, 'createAll')}</button>
          )}
        </div>
      )}
    </div>
  );
}
