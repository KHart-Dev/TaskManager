// アカウント同期の判定ロジック（ブラウザ・Supabase非依存の純粋関数）。
// ローカルとサーバーのどちらを採用するか、競合かどうかをここで決める。
import type { AppData } from '../types';

/** 端末内の Vault 受領記録はアカウント同期のペイロードと比較対象から除く。 */
export function accountSnapshot(data: AppData): AppData {
  const { vaultTaskReceipts: _receipts, vaultLocalOnly: _legacyLocalOnly, ...settings } =
    data.settings as AppData['settings'] & { vaultLocalOnly?: boolean };
  return { ...data, settings };
}

export interface SyncMeta {
  userId: string;
  /** 最後に同期した時点のサーバー revision。 */
  serverRevision: number;
  /** 最後に同期した時点のローカルデータのハッシュ。 */
  syncedHash: string;
  lastSyncedAt: string | null;
  /** ローカルで最後に変更した時刻（競合ダイアログ表示用）。 */
  localUpdatedAt: string | null;
}

export interface ServerSnapshotInfo {
  revision: number;
  updatedAt: string;
  taskCount: number;
  hash: string;
}

export type SyncAction =
  | 'upload' // ローカルをサーバーへ（新規作成 or revision照合付き更新）
  | 'download' // サーバーをローカルへ反映
  | 'upToDate' // 同期済み
  | 'conflict'; // ユーザーに選択させる

export interface SyncDecisionInput {
  /** この端末・このユーザーで一度でも同期したことがあるか。 */
  hasMeta: boolean;
  localDirty: boolean;
  localEmpty: boolean;
  localHash: string;
  server: ServerSnapshotInfo | null;
  metaServerRevision: number | null;
}

/**
 * 同期アクションを決める。
 * - サーバーが空: ローカルをアップロード（ローカルが空でも行を作成して基準を作る）。
 * - 初回（メタなし）: ローカル空ならダウンロード、内容が同じなら同期済み、
 *   両方に異なるデータがあれば競合。
 * - 2回目以降: サーバーが進んでおらずローカルだけ変更されていればアップロード、
 *   サーバーだけ進んでいればダウンロード、両方進んでいれば競合。
 */
export function decideSyncAction(input: SyncDecisionInput): SyncAction {
  const { hasMeta, localDirty, localEmpty, localHash, server, metaServerRevision } = input;
  if (!server) return 'upload';
  if (!hasMeta) {
    if (localEmpty) return 'download';
    if (localHash === server.hash) return 'upToDate';
    return 'conflict';
  }
  const serverAdvanced = server.revision !== metaServerRevision;
  if (!serverAdvanced) return localDirty ? 'upload' : 'upToDate';
  if (localHash === server.hash) return 'upToDate';
  return localDirty ? 'conflict' : 'download';
}

/** データが「空」かどうか（プロジェクトもタスクもドキュメントもない）。 */
export function isEmptyData(data: {
  projects: unknown[];
  tasks: unknown[];
  documents: unknown[];
}): boolean {
  return data.projects.length === 0 && data.tasks.length === 0 && data.documents.length === 0;
}

/** 文字列の簡易ハッシュ（変更検出用。暗号用途ではない）。 */
export function hashString(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
