// Supabase を使ったアカウント同期。
// ローカル保存（localStorage / SQLite スナップショット）の上に重ねる形で、
// ユーザーごとに1件のスナップショットを snapshots テーブルへ同期する。
// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY が未設定なら同期は無効で、
// 従来通りローカル保存のみで動作する。設定手順は docs/SUPABASE.md。
import { useSyncExternalStore } from 'react';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { AppData } from '../types';
import { getData, replaceDataFromSync, subscribeDataChanges, waitForSave } from './store';
import { prepareVaultForAccountSync, subscribeVaultSync, vaultReadyForAccountSync } from './vaultSync';
import {
  accountSnapshot,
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
  | 'vaultPending'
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
  changedSinceReview?: boolean;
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
  return payloadHash(accountSnapshot(getData()));
}

function payloadHash(payload: unknown): string {
  return hashString(JSON.stringify(payload));
}

// ---------- 認証 ----------

let currentUser: User | null = null;
let initialized = false;
let syncInFlight: Promise<void> | null = null;
let syncAgain = false;
let uploadTimer: number | undefined;
let pendingConflict: { revision: number; localHash: string } | null = null;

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
  payload: AppData,
): Promise<boolean> {
  if (!await waitForSave()) throw new Error('Could not save the local snapshot');
  if (currentUser?.id !== userId) return false;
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
  if (currentUser?.id !== userId) return false;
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

function showConflict(userId: string, row: SnapshotRow, changedSinceReview = false) {
  pendingConflict = { revision: row.revision, localHash: localHash() };
  setState({
    status: 'conflict',
    errorMessage: null,
    conflict: {
      serverRevision: row.revision,
      serverUpdatedAt: row.updated_at,
      serverTaskCount: Array.isArray(row.payload?.tasks) ? row.payload.tasks.length : 0,
      localUpdatedAt: loadMeta(userId)?.localUpdatedAt ?? null,
      localTaskCount: getData().tasks.length,
      changedSinceReview,
    },
  });
}

async function settleVault(userId: string) {
  const ready = await prepareVaultForAccountSync();
  if (currentUser?.id !== userId) return false;
  if (ready) return true;
  pendingConflict = null;
  setState({ status: 'vaultPending', conflict: null, errorMessage: null });
  return false;
}

async function runSync(): Promise<void> {
  const supabase = getClient();
  const user = currentUser;
  if (!supabase || !user) return;
  setState({ status: 'syncing', errorMessage: null });
  try {
    const row = await fetchServer(supabase, user.id);
    if (!await settleVault(user.id)) return;
    const meta = loadMeta(user.id);
    const payload = accountSnapshot(getData());
    const hash = payloadHash(payload);
    const serverInfo: ServerSnapshotInfo | null = row
      ? {
          revision: row.revision,
          updatedAt: row.updated_at,
          taskCount: Array.isArray(row.payload?.tasks) ? row.payload.tasks.length : 0,
          hash: payloadHash(accountSnapshot(row.payload)),
        }
      : null;
    const action = decideSyncAction({
      hasMeta: meta !== null,
      localDirty: meta ? hash !== meta.syncedHash : false,
      localEmpty: isEmptyData(payload),
      localHash: hash,
      server: serverInfo,
      metaServerRevision: meta?.serverRevision ?? null,
    });

    if (action === 'conflict' && row) {
      showConflict(user.id, row);
      return;
    }
    if (action === 'download' && row) {
      if (!applyDownload(user.id, row)) throw new Error('invalid server payload');
    }
    if (action === 'upload') {
      const ok = await upload(supabase, user.id, row?.revision ?? null, payload);
      if (currentUser?.id !== user.id) return;
      if (!ok) {
        await refreshConflict(supabase, user.id);
        return;
      }
    }
    if (action === 'upToDate' && row) {
      const lastSyncedAt = meta?.lastSyncedAt ?? new Date().toISOString();
      saveMeta({
        userId: user.id,
        serverRevision: row.revision,
        syncedHash: hash,
        lastSyncedAt,
        localUpdatedAt: meta?.localUpdatedAt ?? null,
      });
      setState({ lastSyncedAt });
    }
    pendingConflict = null;
    setState({ status: 'idle', conflict: null });
  } catch (error) {
    syncError(user.id, error);
  }
}

function syncError(userId: string, error: unknown) {
  if (currentUser?.id !== userId) return;
  setState({
    status: pendingConflict ? 'conflict' : 'error',
    errorMessage: error instanceof Error ? error.message : String(error),
  });
}

async function refreshConflict(supabase: SupabaseClient, userId: string) {
  const row = await fetchServer(supabase, userId);
  if (currentUser?.id !== userId) return;
  if (row) {
    showConflict(userId, row, true);
    return;
  }
  pendingConflict = null;
  setState({ status: 'error', conflict: null, errorMessage: 'Server snapshot no longer exists' });
}

function runExclusive(operation: () => Promise<void>): Promise<void> {
  syncInFlight ??= Promise.resolve().then(operation).finally(() => {
    syncInFlight = null;
    if (syncAgain) {
      syncAgain = false;
      scheduleUpload();
    }
  });
  return syncInFlight;
}

/** 手動同期・起動時・ログイン時・オンライン復帰時に呼ぶ。多重実行は直列化する。 */
export function syncNow(): Promise<void> {
  if (!syncConfigured || !currentUser || state.status === 'conflict') return Promise.resolve();
  if (syncInFlight) syncAgain = true;
  return runExclusive(runSync);
}

/** 採用前に Vault、端末、サーバーを再確認し、確認後に変わった内容は再提示する。 */
export function resolveConflict(choice: 'server' | 'local'): Promise<void> {
  const supabase = getClient();
  const user = currentUser;
  const pending = pendingConflict;
  if (!supabase || !user || !pending || state.status !== 'conflict') return Promise.resolve();
  return runExclusive(async () => {
    setState({ status: 'syncing', errorMessage: null });
    try {
      const row = await fetchServer(supabase, user.id);
      if (!await settleVault(user.id)) return;
      if (!row) {
        pendingConflict = null;
        setState({ status: 'error', conflict: null, errorMessage: 'Server snapshot no longer exists' });
        return;
      }
      const payload = accountSnapshot(getData());
      if (row.revision !== pending.revision || payloadHash(payload) !== pending.localHash) {
        showConflict(user.id, row, true);
        return;
      }
      if (choice === 'server') {
        if (!applyDownload(user.id, row)) throw new Error('invalid server payload');
      } else {
        const ok = await upload(supabase, user.id, row.revision, payload);
        if (currentUser?.id !== user.id) return;
        if (!ok) {
          await refreshConflict(supabase, user.id);
          return;
        }
      }
      pendingConflict = null;
      setState({ status: 'idle', conflict: null });
    } catch (error) {
      syncError(user.id, error);
    }
  });
}

function scheduleUpload() {
  if (!currentUser || state.status === 'conflict' || state.status === 'vaultPending') return;
  const meta = loadMeta(currentUser.id);
  if (meta && localHash() === meta.syncedHash) return;
  if (meta) saveMeta({ ...meta, localUpdatedAt: new Date().toISOString() });
  if (syncInFlight) {
    syncAgain = true;
    return;
  }
  window.clearTimeout(uploadTimer);
  uploadTimer = window.setTimeout(() => void syncNow(), UPLOAD_DEBOUNCE_MS);
}

/** アプリ起動時に一度だけ呼ぶ。未設定時は何もしない。 */
export function initializeSync() {
  if (initialized || !syncConfigured) return;
  initialized = true;
  const supabase = getClient();
  if (!supabase) return;

  if (!autoLoginEnabled()) void supabase.auth.signOut();
  subscribeDataChanges(scheduleUpload);
  subscribeVaultSync(() => {
    if (state.status === 'vaultPending' && vaultReadyForAccountSync()) void syncNow();
  });
  window.addEventListener('online', () => void syncNow());

  supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user ?? null;
    const changed = user?.id !== currentUser?.id;
    currentUser = user;
    if (!user) {
      pendingConflict = null;
      setState({ status: 'signedOut', email: null, conflict: null, errorMessage: null });
      return;
    }
    setState({ email: user.email ?? null, lastSyncedAt: loadMeta(user.id)?.lastSyncedAt ?? null });
    if (changed) {
      pendingConflict = null;
      setState({ status: 'syncing', conflict: null, errorMessage: null });
      void syncNow();
    }
  });
}
