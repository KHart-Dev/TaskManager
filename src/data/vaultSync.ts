import { useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { AppData, AppDocument } from '../types';
import {
  documentToMarkdown, INBOX, noteWithExistingMetadata, NOTES, parseNote, parseTaskRequest,
  safeName, setFrontmatterField, taskRequestTarget, TASKS, tasksToMarkdown,
} from '../vaultMarkdown';
import { getData, importVaultTask, putVaultNote, subscribeDataChanges, waitForSave } from './store';
import { decideVaultNote, type Fingerprint, type NoteBaseline } from './vaultDecision';

interface VaultFile {
  path: string;
  text: string | null;
  fingerprint: Fingerprint | null;
  error: string | null;
}

interface VaultConflict {
  id: string;
  path: string;
  localTitle: string;
  localBody: string;
  localUpdatedAt: string | null;
  vaultTitle: string;
  vaultBody: string;
  vaultUpdatedAt: number;
  localHash: string;
  fileHash: string;
}

interface RequestResult {
  imported: number;
  errors: string[];
  unclassified: Array<{ path: string; project: string }>;
}

interface VaultPreferences {
  root: string;
  enabled: boolean;
}

type VaultState = VaultPreferences & {
  busy: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  conflicts: VaultConflict[];
  requests: RequestResult | null;
};

const PREFS_KEY = 'lattice-vault-preferences-v1';
const BASELINE_PREFIX = 'lattice-vault-baseline-v1:';
const LAST_SYNC_PREFIX = 'lattice-vault-last-sync-v1:';
const desktop = isTauri();
let state: VaultState = {
  root: '', enabled: false, busy: false, error: null, lastSyncedAt: null, conflicts: [], requests: null,
};
const listeners = new Set<() => void>();
const resolutions = new Map<string, { conflict: VaultConflict; choice: 'local' | 'vault' }>();
let baselines = new Map<string, NoteBaseline>();
let listening = false;
let watching = false;
let watchError: string | null = null;
let configuration: Promise<void> | undefined;
let timer: number | undefined;
let running: Promise<void> | undefined;
let rerun = false;

function setState(patch: Partial<VaultState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export function subscribeVaultSync(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVaultSync() {
  return useSyncExternalStore(subscribeVaultSync, () => state);
}

function normalizePath(path: string) {
  return path.replace(/\\/g, '/').toLowerCase();
}

async function sha(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function baselineKey(root: string) {
  return BASELINE_PREFIX + normalizePath(root);
}

function loadBaselines(root: string) {
  const entries = JSON.parse(localStorage.getItem(baselineKey(root)) ?? '[]') as Array<[string, NoteBaseline]>;
  return new Map(entries);
}

function record(root: string, id: string, baseline: NoteBaseline) {
  const previous = baselines.get(id);
  if (previous?.path === baseline.path && previous.localHash === baseline.localHash
      && previous.file.hash === baseline.file.hash && previous.file.modifiedAt === baseline.file.modifiedAt) return;
  const updated = new Map(baselines).set(id, baseline);
  localStorage.setItem(baselineKey(root), JSON.stringify([...updated]));
  baselines = updated;
}

async function requireSave() {
  if (!await waitForSave(true)) throw new Error('SQLite の保存に失敗しました / Could not save to SQLite');
}

function write(root: string, path: string, text: string, expected: Fingerprint | null) {
  return invoke<Fingerprint>('vault_write', { root, path, text, expected });
}

function notePath(data: AppData, doc: AppDocument) {
  const folder = data.folders.find((item) => item.id === doc.folderId);
  const component = (name: string) => safeName([...name].slice(0, 75).join(''));
  const dir = folder ? `${NOTES}/${component(folder.name)}` : NOTES;
  return `${dir}/${component(doc.title)}.md`;
}

async function reconcileNotes(root: string, files: VaultFile[], errors: string[]) {
  const byPath = new Map([...baselines].map(([id, baseline]) => [normalizePath(baseline.path), id]));
  const paths = new Set(files.map((file) => normalizePath(file.path)));
  const notes = await Promise.all(files.flatMap((file) => {
    if (file.text === null || !file.fingerprint) return [];
    return [Promise.resolve().then(async () => {
      const parts = file.path.split('/');
      const filename = parts.pop()!;
      const note = parseNote(filename, file.text!, parts.slice(1).join('/'));
      const id = note.latticeId ?? byPath.get(normalizePath(file.path))
        ?? `vault-${await sha(`${normalizePath(root)}\0${normalizePath(file.path)}`)}`;
      return { file, id, note };
    })];
  }));
  const counts = new Map<string, number>();
  for (const { id } of notes) counts.set(id, (counts.get(id) ?? 0) + 1);
  const conflicts: VaultConflict[] = [];
  for (const { file, id, note } of notes) {
    if (counts.get(id)! > 1) {
      errors.push(`${file.path} — lattice_id が重複しています / Duplicate lattice_id`);
      continue;
    }
    try {
      const snapshot = getData();
      const doc = snapshot.documents.find((item) => item.id === id);
      const baseline = baselines.get(id);
      let fingerprint = file.fingerprint!;
      let markdown = doc ? documentToMarkdown(snapshot, doc) : '';
      let localHash = doc ? await sha(markdown) : '';
      if (getData() !== snapshot) {
        rerun = true;
        continue;
      }
      const folder = snapshot.folders.find((item) => item.id === doc?.folderId)?.name ?? '';
      const sameContent = !!doc && doc.title.trim() === note.title
        && doc.body.replace(/\r\n/g, '\n').replace(/^\n+/, '').trimEnd() === note.body
        && folder === note.folderName && doc.format === (note.format ?? doc.format);
      // Retain the Vault copy when a document was deleted in Lattice.
      if (!doc && baseline?.file.hash === fingerprint.hash) continue;
      let action = doc ? decideVaultNote(localHash, fingerprint, sameContent, baseline) : baseline ? 'conflict' : 'import';
      if (action === 'conflict') {
        const conflict = {
          id, path: file.path, localTitle: doc?.title ?? '', localBody: doc?.body ?? '', localUpdatedAt: doc?.updatedAt ?? null,
          vaultTitle: note.title, vaultBody: note.body, vaultUpdatedAt: fingerprint.modifiedAt,
          localHash, fileHash: fingerprint.hash,
        };
        const resolution = resolutions.get(id);
        resolutions.delete(id);
        if (resolution?.conflict.path !== file.path || resolution.conflict.localHash !== localHash
            || resolution.conflict.fileHash !== fingerprint.hash) {
          conflicts.push(conflict);
          continue;
        }
        if (!doc && resolution.choice === 'local') {
          record(root, id, { path: file.path, localHash, file: fingerprint });
          continue;
        }
        action = resolution.choice === 'local' ? 'export' : 'import';
      }
      if (action === 'import') {
        const imported = putVaultNote(note, id, true);
        markdown = documentToMarkdown(getData(), imported);
        await requireSave();
        localHash = await sha(markdown);
      }
      if (action === 'export') {
        fingerprint = await write(root, file.path, noteWithExistingMetadata(markdown, file.text!), fingerprint);
      } else if (!note.latticeId) {
        fingerprint = await write(root, file.path, setFrontmatterField(file.text!, 'lattice_id', id), fingerprint);
      }
      record(root, id, { path: file.path, localHash, file: fingerprint });
    } catch (error) {
      errors.push(`${file.path} — ${String(error)}`);
    }
  }

  const snapshot = getData();
  await requireSave();
  if (getData() !== snapshot) {
    rerun = true;
    return conflicts;
  }
  for (const doc of snapshot.documents) {
    if (counts.has(doc.id)) continue;
    const baseline = baselines.get(doc.id);
    // Unreadable files are occupied too. Keep their local counterparts untouched.
    if (baseline && paths.has(normalizePath(baseline.path))) continue;
    const markdown = documentToMarkdown(snapshot, doc);
    const localHash = await sha(markdown);
    if (getData() !== snapshot) {
      rerun = true;
      break;
    }
    // A Vault deletion does not delete the Lattice document.
    if (baseline?.localHash === localHash) continue;
    let path = baseline?.path ?? notePath(snapshot, doc);
    const stem = path.replace(/\.md$/i, '');
    let suffix = 2;
    while (paths.has(normalizePath(path))) path = `${stem} (${suffix++}).md`;
    paths.add(normalizePath(path));
    try {
      const fingerprint = await write(root, path, markdown, null);
      record(root, doc.id, { path, localHash, file: fingerprint });
    } catch (error) {
      errors.push(`${path} — ${String(error)}`);
    }
  }
  return conflicts;
}

async function reconcileInbox(root: string, files: VaultFile[]) {
  const result: RequestResult = { imported: 0, errors: [], unclassified: [] };
  let attempted = false;
  for (const file of files) {
    try {
      if (file.text === null || !file.fingerprint) throw new Error(file.error ?? 'File is unreadable');
      const request = parseTaskRequest(file.text);
      if (!request) continue;
      attempted = true;
      const receipt = JSON.stringify([normalizePath(root), normalizePath(file.path), file.fingerprint.hash]);
      const snapshot = getData();
      const alreadyImported = snapshot.settings.vaultTaskReceipts?.includes(receipt);
      if (!alreadyImported) {
        const { projectId, statusId, unclassified } = taskRequestTarget(snapshot, request.project, request.status);
        importVaultTask({
          projectId, statusId, parentId: null, title: request.title, description: request.description,
          priority: request.priority, dueDate: request.dueDate,
        }, receipt);
        await requireSave();
        result.imported++;
        if (unclassified) result.unclassified.push({ path: file.path, project: request.project });
      } else {
        await requireSave();
      }
      await write(root, file.path, request.acknowledged, file.fingerprint);
    } catch (error) {
      attempted = true;
      result.errors.push(`${file.path} — ${String(error)}`);
    }
  }
  return attempted ? result : null;
}

async function reconcile(root: string) {
  await requireSave();
  const files = await invoke<VaultFile[]>('vault_scan', { root });
  const noteFiles = files.filter((file) => file.path.startsWith(`${NOTES}/`));
  const errors = noteFiles.flatMap((file) => file.error ? [`${file.path} — ${file.error}`] : []);
  const conflicts = await reconcileNotes(root, noteFiles, errors);
  const requests = await reconcileInbox(root, files.filter((file) => file.path.startsWith(`${INBOX}/`)));
  const taskFile = files.find((file) => file.path === TASKS);
  try {
    const snapshot = getData();
    await requireSave();
    if (getData() !== snapshot) {
      rerun = true;
    } else {
      const text = tasksToMarkdown(snapshot);
      if (taskFile?.error && !taskFile.fingerprint) throw new Error(taskFile.error);
      if (taskFile?.text !== text) {
        await write(root, TASKS, text, taskFile?.fingerprint ?? null);
      }
    }
  } catch (error) {
    errors.push(`${TASKS} — ${String(error)}`);
  }
  if (watchError) errors.push(watchError);
  let lastSyncedAt = state.lastSyncedAt;
  if (!errors.length && !conflicts.length && !requests?.errors.length) {
    const now = new Date().toISOString();
    localStorage.setItem(LAST_SYNC_PREFIX + normalizePath(root), now);
    lastSyncedAt = now;
  }
  const unclassified = new Map((state.requests?.unclassified ?? []).map((item) => [item.path, item]));
  for (const item of requests?.unclassified ?? []) unclassified.set(item.path, item);
  setState({
    conflicts,
    error: errors.length ? errors.join('\n') : null,
    ...(requests || state.requests ? {
      requests: {
        imported: (state.requests?.imported ?? 0) + (requests?.imported ?? 0),
        errors: requests?.errors ?? [],
        unclassified: [...unclassified.values()],
      },
    } : {}),
    lastSyncedAt,
  });
}

function reconcileNow() {
  if (running) return running;
  window.clearTimeout(timer);
  timer = undefined;
  setState({ busy: true });
  running = reconcile(state.root).catch((error: unknown) => {
    setState({ error: String(error) });
  }).finally(() => {
    running = undefined;
    setState({ busy: Boolean(configuration) });
    if (rerun) {
      rerun = false;
      schedule();
    }
  });
  return running;
}

export function vaultReadyForAccountSync() {
  return !configuration && (!state.enabled || (watching && !state.error && !state.conflicts.length));
}

/** 通知のデバウンス中にアカウント同期が始まっても、先に Vault の変更を確認する。 */
export async function prepareVaultForAccountSync(): Promise<boolean> {
  await configuration;
  if (state.enabled && watching) {
    await running;
    if (configuration) return prepareVaultForAccountSync();
    if (state.enabled && watching) await reconcileNow();
  }
  return vaultReadyForAccountSync();
}

function schedule(delay = 400) {
  if (!state.enabled || !watching || configuration) return;
  if (running) {
    rerun = true;
    return;
  }
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void reconcileNow(), delay);
}

async function startWatcher() {
  if (!listening) {
    await listen('vault-changed', () => schedule(0));
    await listen<string>('vault-watch-error', ({ payload }) => {
      watchError = payload;
      setState({ error: payload });
    });
    listening = true;
    let previous = getData();
    subscribeDataChanges(() => {
      const current = getData();
      const changed = (['documents', 'folders', 'tasks', 'projects', 'statuses'] as const).some((key) =>
        JSON.stringify(current[key]) !== JSON.stringify(previous[key]));
      previous = current;
      if (changed) schedule();
    });
  }
  baselines = loadBaselines(state.root);
  await invoke('vault_watch', { root: state.root });
  watching = true;
  watchError = null;
}

async function configureSession(preferences: VaultPreferences, persist: boolean) {
  setState({ busy: true });
  window.clearTimeout(timer);
  try {
    await running;
    if (persist) localStorage.setItem(PREFS_KEY, JSON.stringify(preferences));
    if (watching) {
      watching = false;
      await invoke('vault_watch', { root: null });
    }
    const differentRoot = state.root !== preferences.root;
    if (differentRoot || !preferences.enabled) resolutions.clear();
    setState({
      ...preferences, error: null,
      ...(differentRoot ? {
        lastSyncedAt: localStorage.getItem(LAST_SYNC_PREFIX + normalizePath(preferences.root)),
        requests: null,
      } : {}),
      ...(differentRoot || !preferences.enabled ? { conflicts: [] } : {}),
    });
    if (state.enabled) await startWatcher();
  } catch (error) {
    setState({ error: String(error) });
  }
}

function configure(preferences: VaultPreferences, persist: boolean) {
  configuration ??= Promise.resolve().then(() => configureSession(preferences, persist)).finally(() => {
    configuration = undefined;
    setState({ busy: false });
    schedule(0);
  });
  return configuration;
}

export async function initializeVaultSync() {
  if (!desktop) return;
  try {
    const preferences = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as VaultPreferences | null;
    if (preferences?.root) await configure(preferences, false);
  } catch (error) {
    setState({ error: String(error) });
  }
}

export async function chooseVaultRoot() {
  try {
    const root = await invoke<string | null>('vault_pick');
    if (root) await configure({ root, enabled: state.enabled }, true);
  } catch (error) {
    setState({ error: String(error) });
  }
}

export function setVaultEnabled(enabled: boolean) {
  if (!state.root) return;
  void configure({ root: state.root, enabled }, true);
}

export function retryVaultSync() {
  if (!state.enabled) return;
  if (watching && !watchError) schedule(0);
  else void configure({ root: state.root, enabled: true }, false);
}

export function resolveVaultConflict(conflict: VaultConflict, choice: 'local' | 'vault') {
  resolutions.set(conflict.id, { conflict, choice });
  schedule(0);
}
