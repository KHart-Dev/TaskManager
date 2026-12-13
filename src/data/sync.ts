// Supabase を使ったアカウント同期。
// ローカル保存（localStorage / SQLite スナップショット）の上に重ねる形で、
// ユーザーごとに1件のスナップショットを snapshots テーブルへ同期する。
// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY が未設定なら同期は無効で、
// 従来通りローカル保存のみで動作する。設定手順は docs/SUPABASE.md。
import { useSyncExternalStore } from 'react';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { AppData } from '../types';
import { getData, replaceDataFromSync, subscribeDataChanges, waitForSave } from './store';
import {
  decideSyncAction,
  hashString,
  isEmptyData,
  type ServerSnapshotInfo,
  type SyncMeta,
} from './syncLogic';

const META_KEY = 'lattice-sync-meta-v1';
export const AUTO_LOGIN_KEY = 'lattice.autoLogin';
export const ACCOUNT_CHOICE_KEY = 'lattice.accountChoice';

export function autoLoginEnabled(): boolean {
  try { return localStorage.getItem(AUTO_LOGIN_KEY) !== '0'; } catch { return true; }
}
export function setAutoLogin(enabled: boolean) {
  try { localStorage.setItem(AUTO_LOGIN_KEY, enabled ? '1' : '0'); } catch { /* noop */ }
}
const UPLOAD_DEBOUNCE_MS = 2000;

export type SyncStatus =
  | 'localOnly'
  | 'unconfigured' // 環境変数未設定
  | 'signedOut'
  | 'syncing'
  | 'idle' // ログイン中・同期済み
  | 'error'
  | 'conflict';

export interface SyncConflict {
  serverRevision: number;
  serverUpdatedAt: string;
  serverTaskCount: number;
  localUpdatedAt: string | null;
  localTaskCount: number;
}

export interface SyncState {
  status: SyncStatus;
  email: string | null;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  conflict: SyncConflict | null;
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
export const syncConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let client: SupabaseClient | null = null;
function getClient(): SupabaseClient | null {
  if (!syncConfigured) return null;
  client ??= createClient(supabaseUrl!, supabaseAnonKey!, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

let state: SyncState = {
  status: syncConfigured ? 'signedOut' : 'unconfigured',
  email: null,
  lastSyncedAt: null,
  errorMessage: null,
  conflict: null,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function localOnly(): boolean {
  if (!getData().settings.vaultLocalOnly) return false;
  if (state.status !== 'localOnly') setState({ status: 'localOnly', conflict: null, errorMessage: null });
  return true;
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

// ---------- 同期メタ（端末内 localStorage） ----------

function loadMeta(userId: string): SyncMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return null;
    const meta = JSON.parse(raw) as SyncMeta;
    return meta.userId === userId ? meta : null;
  } catch {
    return null;
  }
}

function saveMeta(meta: SyncMeta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // メタを保存できなくても同期自体は続行する（次回競合判定になる場合がある）。
  }
}

function localHash(): string {
  return hashString(JSON.stringify(getData()));
}

function payloadHash(payload: unknown): string {
  return hashString(JSON.stringify(payload));
}

// ---------- 認証 ----------

let currentUser: User | null = null;
let initialized = false;
let initialSyncDone = false;
let syncInFlight: Promise<void> | null = null;
let uploadTimer: number | undefined;
let pendingServerPayload: { payload: AppData; info: ServerSnapshotInfo } | null = null;

const PUBLIC_APP_URL = 'https://lattice-anu.pages.dev/app/';

/** 認証メールのリンク先。Web版は現在のURL、Windows版は公開ブラウザ版へ戻す。 */
function authRedirectTo(): string {
  if (typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
    return window.location.origin + window.location.pathname;
  }
  return PUBLIC_APP_URL;
}

export async function signUp(email: string, password: string): Promise<string | null> {
  const supabase = getClient();
  if (!supabase) return 'unconfigured';
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: authRedirectTo() },
  });
  if (error) return error.message;
  // メール確認が有効なプロジェクトではセッションが返らない。
  return data.session ? null : 'confirmEmail';
}

export async function resendConfirmation(email: string): Promise<string | null> {
  const supabase = getClient();
  if (!supabase) return 'unconfigured';
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: authRedirectTo() },
  });
  return error ? error.message : null;
}

export async function signIn(email: string, password: string): Promise<string | null> {
  const supabase = getClient();
  if (!supabase) return 'unconfigured';
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return error ? error.message : null;
}

export async function signOut(): Promise<void> {
  const supabase = getClient();
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function resetPassword(email: string): Promise<string | null> {
  const supabase = getClient();
  if (!supabase) return 'unconfigured';
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: authRedirectTo(),
  });
  return error ? error.message : null;
}

// ---------- 同期本体 ----------

interface SnapshotRow {
  revision: number;
  payload: AppData;
  updated_at: string;
}

async function fetchServer(supabase: SupabaseClient, userId: string): Promise<SnapshotRow | null> {
  const { data, error } = await supabase
    .from('snapshots')
    .select('revision, payload, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as SnapshotRow | null;
}

/** アップロード。expectedRevision が null なら新規作成、数値なら照合付き更新。競合なら false。 */
async function upload(
  supabase: SupabaseClient,
  userId: string,
  expectedRevision: number | null,
): Promise<boolean> {
  await waitForSave();
  if (localOnly()) return false;
  const payload = getData();
  const nextRevision = (expectedRevision ?? 0) + 1;
  if (expectedRevision === null) {
    const { error } = await supabase
      .from('snapshots')
      .insert({ user_id: userId, revision: nextRevision, payload });
    if (error) {
      // 既に行がある（他端末が先に作成）場合は競合として扱う。
      if (error.code === '23505') return false;
      throw new Error(error.message);
    }
  } else {
    const { data, error } = await supabase
      .from('snapshots')
      .update({ revision: nextRevision, payload, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('revision', expectedRevision)
      .select('revision');
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return false; // revision不一致＝他端末が先に更新
  }
  saveMeta({
    userId,
    serverRevision: nextRevision,
    syncedHash: payloadHash(payload),
    lastSyncedAt: new Date().toISOString(),
    localUpdatedAt: loadMeta(userId)?.localUpdatedAt ?? null,
  });
  setState({ lastSyncedAt: new Date().toISOString() });
  return true;
}

function applyDownload(userId: string, row: SnapshotRow): boolean {
  if (!replaceDataFromSync(row.payload)) return false;
  saveMeta({
    userId,
    serverRevision: row.revision,
    syncedHash: localHash(),
    lastSyncedAt: new Date().toISOString(),
    localUpdatedAt: loadMeta(userId)?.localUpdatedAt ?? null,
  });
  setState({ lastSyncedAt: new Date().toISOString() });
  return true;
}

async function runSync(): Promise<void> {
  const supabase = getClient();
  const user = currentUser;
  if (localOnly() || !supabase || !user) return;
  setState({ status: 'syncing', errorMessage: null });
  try {
    const meta = loadMeta(user.id);
    const row = await fetchServer(supabase, user.id);
    if (localOnly()) return;
    const serverInfo: ServerSnapshotInfo | null = row
      ? {
          revision: row.revision,
          updatedAt: row.updated_at,
          taskCount: Array.isArray(row.payload?.tasks) ? row.payload.tasks.length : 0,
          hash: payloadHash(row.payload),
        }
      : null;
    const hash = localHash();
    const action = decideSyncAction({
      hasMeta: meta !== null,
      localDirty: meta ? hash !== meta.syncedHash : false,
      localEmpty: isEmptyData(getData()),
      localHash: hash,
      server: serverInfo,
      metaServerRevision: meta?.serverRevision ?? null,
    });

    if (action === 'upToDate') {
      if (row) {
        saveMeta({
          userId: user.id,
          serverRevision: row.revision,
          syncedHash: hash,
          lastSyncedAt: meta?.lastSyncedAt ?? new Date().toISOString(),
          localUpdatedAt: meta?.localUpdatedAt ?? null,
        });
        setState({ lastSyncedAt: meta?.lastSyncedAt ?? new Date().toISOString() });
      }
      setState({ status: 'idle', conflict: null });
    } else if (action === 'download' && row) {
      if (!applyDownload(user.id, row)) throw new Error('invalid server payload');
      setState({ status: 'idle', conflict: null });
    } else if (action === 'upload') {
      const ok = await upload(supabase, user.id, row ? row.revision : null);
      if (localOnly()) return;
      if (!ok) {
        // アップロード直前に他端末が更新した。最新を取り直して競合として提示する。
        await presentConflict(supabase, user.id);
        return;
      }
      setState({ status: 'idle', conflict: null });
    } else if (action === 'conflict' && row && serverInfo) {
      pendingServerPayload = { payload: row.payload, info: serverInfo };
      setState({
        status: 'conflict',
        conflict: {
          serverRevision: row.revision,
          serverUpdatedAt: row.updated_at,
          serverTaskCount: serverInfo.taskCount,
          localUpdatedAt: meta?.localUpdatedAt ?? null,
          localTaskCount: getData().tasks.length,
        },
      });
    }
    initialSyncDone = true;
  } catch (error) {
    if (localOnly()) return;
    // オフライン・通信エラー時はローカル保存を継続し、エラー表示のみ行う。
    setState({
      status: 'error',
      errorMessage: error instanceof Error ? error.message : String(error),
    });
  }
}

async function presentConflict(supabase: SupabaseClient, userId: string): Promise<void> {
  const row = await fetchServer(supabase, userId);
  if (localOnly()) return;
  if (!row) {
    setState({ status: 'idle', conflict: null });
    return;
  }
  const info: ServerSnapshotInfo = {
    revision: row.revision,
    updatedAt: row.updated_at,
    taskCount: Array.isArray(row.payload?.tasks) ? row.payload.tasks.length : 0,
    hash: payloadHash(row.payload),
  };
  pendingServerPayload = { payload: row.payload, info };
  setState({
    status: 'conflict',
    conflict: {
      serverRevision: row.revision,
      serverUpdatedAt: row.updated_at,
      serverTaskCount: info.taskCount,
      localUpdatedAt: loadMeta(userId)?.localUpdatedAt ?? null,
      localTaskCount: getData().tasks.length,
    },
  });
  initialSyncDone = true;
}

/** 手動同期・起動時・ログイン時・オンライン復帰時に呼ぶ。多重実行は直列化する。 */
export function syncNow(): Promise<void> {
  if (localOnly() || !syncConfigured || !currentUser) return Promise.resolve();
  if (state.status === 'conflict') return Promise.resolve();
  syncInFlight ??= runSync().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

/** 競合の解決。'server' はサーバー採用、'local' はこの端末のデータで上書き。 */
export async function resolveConflict(choice: 'server' | 'local'): Promise<void> {
  const supabase = getClient();
  const user = currentUser;
  const pending = pendingServerPayload;
  if (localOnly() || !supabase || !user || !pending) return;
  setState({ status: 'syncing', errorMessage: null });
  try {
    if (choice === 'server') {
      const row: SnapshotRow = {
        revision: pending.info.revision,
        payload: pending.payload,
        updated_at: pending.info.updatedAt,
      };
      if (!applyDownload(user.id, row)) throw new Error('invalid server payload');
    } else {
      const ok = await upload(supabase, user.id, pending.info.revision);
      if (localOnly()) return;
      if (!ok) {
        await presentConflict(supabase, user.id);
        return;
      }
    }
    pendingServerPayload = null;
    setState({ status: 'idle', conflict: null });
  } catch (error) {
    if (localOnly()) return;
    setState({
      status: 'error',
      errorMessage: error instanceof Error ? error.message : String(error),
    });
  }
}

function scheduleUpload() {
  if (localOnly()) return;
  if (!currentUser || !initialSyncDone || state.status === 'conflict') return;
  const meta = loadMeta(currentUser.id);
  if (meta && localHash() === meta.syncedHash) return; // 同期済み内容（ダウンロード反映等）
  if (meta) saveMeta({ ...meta, localUpdatedAt: new Date().toISOString() });
  window.clearTimeout(uploadTimer);
  uploadTimer = window.setTimeout(() => void syncNow(), UPLOAD_DEBOUNCE_MS);
}

/** アプリ起動時に一度だけ呼ぶ。未設定時は何もしない。 */
export function initializeSync() {
  if (initialized || localOnly() || !syncConfigured) return;
  initialized = true;
  const supabase = getClient();
  if (!supabase) return;

  // 自動ログインが無効なら、保存済みセッションを破棄して未ログインで開始する。
  if (!autoLoginEnabled()) void supabase.auth.signOut();
  subscribeDataChanges(scheduleUpload);
  window.addEventListener('online', () => void syncNow());

  supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user ?? null;
    const changed = user?.id !== currentUser?.id;
    currentUser = user;
    if (localOnly()) return;
    if (!user) {
      initialSyncDone = false;
      pendingServerPayload = null;
      setState({ status: 'signedOut', email: null, conflict: null, errorMessage: null });
      return;
    }
    setState({ email: user.email ?? null, lastSyncedAt: loadMeta(user.id)?.lastSyncedAt ?? null });
    if (changed) {
      initialSyncDone = false;
      void syncNow();
    }
  });
}
