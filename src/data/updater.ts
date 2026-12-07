import { useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getData, waitForSave } from './store';
import { t } from '../i18n';

/**
 * アプリ内アップデート（Windows版のみ）。
 * エンドポイントは GitHub Releases の latest.json。
 * 署名鍵・Rust側プラグイン登録・リリース手順は docs/UPDATER.md を参照。
 */

export type UpdateState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'upToDate'; version: string }
  | { phase: 'available'; version: string; notes: string }
  | { phase: 'downloading'; percent: number | null }
  | { phase: 'readyToRestart'; version: string }
  | { phase: 'error'; message: string };

let state: UpdateState = { phase: 'idle' };
let pendingUpdate: Update | null = null;
let currentVersion: string | null = null;
const listeners = new Set<() => void>();

function setState(next: UpdateState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

export async function appVersion(): Promise<string | null> {
  if (!isTauri()) return null;
  currentVersion ??= await getVersion().catch(() => null);
  return currentVersion;
}

/** 更新を確認する。silent のときは失敗・最新でも画面に騒がせない。 */
export async function checkForUpdate(silent = false): Promise<void> {
  if (!isTauri()) return;
  if (state.phase === 'checking' || state.phase === 'downloading') return;
  if (!silent) setState({ phase: 'checking' });
  try {
    const update = await check();
    if (update) {
      pendingUpdate = update;
      setState({ phase: 'available', version: update.version, notes: update.body ?? '' });
    } else if (!silent) {
      setState({ phase: 'upToDate', version: (await appVersion()) ?? '' });
    } else if ((state as UpdateState).phase === 'checking') {
      setState({ phase: 'idle' });
    }
  } catch (error) {
    if (!silent) {
      setState({ phase: 'error', message: error instanceof Error ? error.message : String(error) });
    } else if ((state as UpdateState).phase === 'checking') {
      setState({ phase: 'idle' });
    }
  }
}

/** 起動時の自動チェック。失敗しても静かに無視する。 */
export function checkForUpdateOnStartup(): void {
  void checkForUpdate(true);
}

/** ダウンロードしてインストールする。完了後は再起動待ち状態になる。 */
export async function downloadAndInstall(): Promise<void> {
  const update = pendingUpdate;
  if (!update || state.phase === 'downloading') return;
  const version = update.version;
  let downloaded = 0;
  let total: number | null = null;
  setState({ phase: 'downloading', percent: null });
  try {
    await update.download((event) => {
      if (event.event === 'Started') {
        total = event.data.contentLength ?? null;
      } else if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        setState({
          phase: 'downloading',
          percent: total ? Math.min(100, Math.round((downloaded / total) * 100)) : null,
        });
      }
    });
    if (!(await waitForSave())) {
      throw new Error(t(getData().settings.language, 'saveErrorBanner'));
    }
    await update.install();
    pendingUpdate = null;
    setState({ phase: 'readyToRestart', version });
  } catch (error) {
    setState({ phase: 'error', message: error instanceof Error ? error.message : String(error) });
  }
}

export async function restartApp(): Promise<void> {
  await relaunch();
}

export const RELEASES_URL = 'https://github.com/KHart-Dev/TaskManager/releases/latest';
