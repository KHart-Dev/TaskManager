import { isTauri } from '@tauri-apps/api/core';
import type { Language } from '../types';
import { localeOf } from '../i18n';
import { chooseVaultRoot, resolveVaultConflict, retryVaultSync, setVaultEnabled, useVaultSync } from '../data/vaultSync';
import Icon from './Icon';

function labels(lang: Language) {
  return lang === 'ja' ? {
    heading: 'Vault 同期', pick: 'Vault フォルダを選択', unset: 'フォルダ未設定', enabled: '自動同期',
    windows: '自動同期はデスクトップ版で利用できます。',
    accountSync: 'アカウント同期と併用できます。Vault から取り込んだメモとタスクは、ログイン中のアカウントでも同期されます。',
    deleted: 'Lattice 側で削除済み',
    off: 'オフ', busy: '同期中', active: 'オン', never: '同期履歴なし', last: '最終同期',
    conflicts: '競合', failed: '要確認', retry: '再同期', local: 'Lattice を採用', vault: 'Vault を採用',
    compare: '変更内容を比較', requests: 'タスク依頼', imported: '件取り込み', errors: '件失敗',
    unknown: 'プロジェクト未指定', unclassified: '未分類へ取り込み',
  } : {
    heading: 'Vault sync', pick: 'Choose Vault folder', unset: 'No folder selected', enabled: 'Automatic sync',
    windows: 'Automatic sync is available in the desktop app.',
    accountSync: 'Works with account sync. Imported notes and tasks also sync through your signed-in account.',
    deleted: 'Deleted in Lattice',
    off: 'Off', busy: 'Syncing', active: 'On', never: 'Never synced', last: 'Last sync',
    conflicts: 'Conflicts', failed: 'Needs attention', retry: 'Sync again', local: 'Keep Lattice', vault: 'Keep Vault',
    compare: 'Compare changes', requests: 'Task requests', imported: ' imported', errors: ' failed',
    unknown: 'No project specified', unclassified: 'Imported as unclassified',
  };
}

function statusText(sync: ReturnType<typeof useVaultSync>, lang: Language) {
  const copy = labels(lang);
  const status = !sync.enabled ? copy.off : sync.busy ? copy.busy : copy.active;
  const parts = [status];
  if (sync.conflicts.length) parts.push(`${copy.conflicts} ${sync.conflicts.length}`);
  if (sync.error || sync.requests?.errors.length || sync.requests?.unclassified.length) parts.push(copy.failed);
  if (sync.lastSyncedAt) parts.push(`${copy.last} ${new Date(sync.lastSyncedAt).toLocaleString(localeOf(lang))}`);
  else if (sync.enabled) parts.push(copy.never);
  return parts.join(' · ');
}

export function VaultStatus({ lang, onOpen }: { lang: Language; onOpen: () => void }) {
  const sync = useVaultSync();
  if (!sync.root && !sync.error) return null;
  const copy = labels(lang);
  const error = sync.error?.split('\n')[0] ?? sync.requests?.errors[0];
  return (
    <div className="vault-status" role="status">
      <button type="button" className="btn-with-icon" onClick={onOpen}>
        <Icon name="sync" />{copy.heading} · {statusText(sync, lang)}
      </button>
      {sync.enabled && error && <span className="small">{error}</span>}
      {sync.enabled && sync.requests?.unclassified.length ? <span className="small">{copy.unclassified}</span> : null}
    </div>
  );
}

export default function VaultSettings({ lang }: { lang: Language }) {
  const sync = useVaultSync();
  const copy = labels(lang);
  const time = (date: number | string) => new Date(date).toLocaleString(localeOf(lang));
  return (
    <section className="panel vault-settings">
      <h3 className="section-heading"><Icon name="sync" />{copy.heading}</h3>
      {!isTauri() ? <p className="muted">{copy.windows}</p> : (
        <>
          <div className="inline-form">
            <button type="button" className="btn-with-icon" disabled={sync.busy} onClick={() => void chooseVaultRoot()}>
              <Icon name="folder" />{copy.pick}
            </button>
            <span className="muted vault-path">{sync.root || copy.unset}</span>
          </div>
          <label className="checkbox-label">
            <input type="checkbox" role="switch" checked={sync.enabled} disabled={!sync.root || sync.busy}
              onChange={(event) => setVaultEnabled(event.target.checked)} />
            {copy.enabled}
          </label>
          <p className="muted small">{copy.accountSync}</p>
          <div className="inline-form">
            <span role="status">{statusText(sync, lang)}</span>
            {sync.enabled && <button type="button" disabled={sync.busy} onClick={retryVaultSync}>{copy.retry}</button>}
          </div>
          {sync.error && <p className="error-box vault-error" role="alert">{sync.error}</p>}
          {sync.conflicts.map((conflict) => (
            <div className="vault-conflict" key={conflict.id}>
              <p role="alert"><strong>{copy.conflicts}</strong> · {conflict.path}</p>
              <details>
                <summary>{copy.compare}</summary>
                <div className="vault-versions">
                  <div>
                    <strong>Lattice{conflict.localUpdatedAt ? ` · ${time(conflict.localUpdatedAt)}` : ''}</strong>
                    <pre>{conflict.localUpdatedAt ? `${conflict.localTitle}\n\n${conflict.localBody}` : copy.deleted}</pre>
                  </div>
                  <div><strong>Vault · {time(conflict.vaultUpdatedAt)}</strong><pre>{conflict.vaultTitle}{'\n\n'}{conflict.vaultBody}</pre></div>
                </div>
              </details>
              <div className="inline-form">
                <button type="button" disabled={sync.busy} onClick={() => resolveVaultConflict(conflict, 'local')}>{copy.local}</button>
                <button type="button" disabled={sync.busy} onClick={() => resolveVaultConflict(conflict, 'vault')}>{copy.vault}</button>
              </div>
            </div>
          ))}
          {sync.requests && (
            <div>
              <h4>{copy.requests} · {sync.requests.imported}{copy.imported} · {sync.requests.errors.length}{copy.errors}</h4>
              {sync.requests.errors.map((error) => <p className="error-box" key={error}>{error}</p>)}
              {sync.requests.unclassified.map(({ path, project }) => (
                <p className="muted" role="status" key={path}>{path} · {project || copy.unknown} · {copy.unclassified}</p>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
