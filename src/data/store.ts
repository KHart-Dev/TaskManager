// データアクセス層。
// Web 版は localStorage、Windows 版は Rust コマンド経由で SQLite に保存する。
// UI コンポーネントはこのモジュール経由でのみデータに触れる。
import { useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  AppData,
  Attachment,
  AppDocument,
  DocumentFormat,
  Id,
  Milestone,
  Priority,
  Project,
  Reminder,
  SavedView,
  Tag,
  Task,
  TaskStatus,
  UNCLASSIFIED_PROJECT_ID,
  emptyData,
} from '../types';
import { t } from '../i18n';
import {
  acknowledgeCompletedTaskReminders,
  autoRescheduleEnabled,
  buildDuplicateTask,
  checkAttachmentLimits,
  propagateReschedule,
  readBackup,
  selfAndDescendantIds,
  wouldCreateDependencyCycle,
  type AttachmentError,
  type DecompositionItem,
} from './logic';

export { decomposeLocally, selfAndDescendantIds, wouldCreateDependencyCycle } from './logic';
export type { DecompositionItem } from './logic';

const STORAGE_KEY = 'lattice-data-v2';
const LEGACY_STORAGE_KEYS = ['lattice-data-v1', 'taskmanager-data-v1'];
let webNeedsMigration = false;


function loadWebData(): AppData {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    const legacy = raw === null;
    if (legacy) {
      for (const key of LEGACY_STORAGE_KEYS) {
        raw = localStorage.getItem(key);
        if (raw !== null) break;
      }
    }
    if (!raw) return emptyData();
    const restored = readBackup(JSON.parse(raw));
    webNeedsMigration = legacy;
    return restored;
  } catch (error) {
    console.error('Failed to load data from localStorage', error);
    return emptyData();
  }
}

const desktop = isTauri();
let data: AppData = desktop ? emptyData() : loadWebData();
let savedData = data;
let revision = 0;
let pendingSave: Promise<boolean> | undefined;
let saveError = false;
const listeners = new Set<() => void>();

export async function initializeStore() {
  if (!desktop) {
    if (webNeedsMigration) persist();
    return;
  }
  const snapshot = await invoke<{ revision: number; payload: AppData } | null>('load_snapshot');
  if (snapshot) {
    data = readBackup(snapshot.payload);
    revision = snapshot.revision;
    if (JSON.stringify(snapshot.payload) === JSON.stringify(data)) {
      savedData = data;
    } else {
      await saveDesktopData();
    }
  }
  await getCurrentWindow().onCloseRequested(async (event) => {
    if (await saveDesktopData()) return;
    const discard = window.confirm(t(data.settings.language, 'discardUnsavedConfirm'));
    if (!discard) event.preventDefault();
  });
}

function setSaveError(failed: boolean) {
  if (saveError === failed) return;
  saveError = failed;
  listeners.forEach((listener) => listener());
}

function saveDesktopData(): Promise<boolean> {
  pendingSave ??= Promise.resolve().then(async () => {
    try {
      while (savedData !== data) {
        const payload = data;
        revision = await invoke<number>('save_snapshot', { revision, payload });
        savedData = payload;
      }
      setSaveError(false);
      return true;
    } catch (error) {
      console.error('Failed to save data to SQLite', error);
      setSaveError(true);
      return false;
    } finally {
      pendingSave = undefined;
    }
  });
  return pendingSave;
}

export function useSaveError(): boolean {
  return useSyncExternalStore(subscribe, () => saveError);
}

export function waitForSave(retry = false): Promise<boolean> {
  if (desktop && retry && saveError) return saveDesktopData();
  return pendingSave ?? Promise.resolve(!saveError);
}

function persist() {
  if (desktop) {
    void saveDesktopData();
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    setSaveError(false);
  } catch (error) {
    console.error('Failed to persist data to localStorage', error);
    setSaveError(true);
  }
}

const changeListeners = new Set<() => void>();

/** データ変更（ローカル保存後）を購読する。アカウント同期のアップロード検知用。 */
export function subscribeDataChanges(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function emit() {
  persist();
  listeners.forEach((l) => l());
  changeListeners.forEach((l) => l());
}

/**
 * 同期でダウンロードしたスナップショットをローカルへ反映する。
 * 形式が不正なら false（ローカルデータは変更しない）。
 */
export function replaceDataFromSync(payload: unknown): boolean {
  try {
    const downloaded = readBackup(payload as Parameters<typeof readBackup>[0]);
    const receipts = data.settings.vaultTaskReceipts;
    if (receipts) downloaded.settings.vaultTaskReceipts = receipts;
    else delete downloaded.settings.vaultTaskReceipts;
    data = downloaded;
    emit();
    return true;
  } catch {
    return false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): AppData {
  return data;
}

/** 全ビュー共通の単一データを購読するフック。 */
export function useData(): AppData {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function getData(): AppData {
  return data;
}

function update(mutator: (draft: AppData) => void) {
  const draft: AppData = JSON.parse(JSON.stringify(data)) as AppData;
  mutator(draft);
  acknowledgeCompletedTaskReminders(draft);
  data = draft;
  emit();
}

export function uid(): Id {
  return (
    Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
  );
}

function now(): string {
  return new Date().toISOString();
}

// ---------- プロジェクト ----------

// 新規プロジェクトの初期ステータス名は作成時点の言語で付ける（以後はユーザーデータ）。
const DEFAULT_STATUSES: Array<{
  nameKey: 'statusNotStarted' | 'statusInProgress' | 'statusReview' | 'statusDone';
  color: string;
  isDone: boolean;
}> = [
  { nameKey: 'statusNotStarted', color: '#6b7280', isDone: false },
  { nameKey: 'statusInProgress', color: '#2563eb', isDone: false },
  { nameKey: 'statusReview', color: '#d97706', isDone: false },
  { nameKey: 'statusDone', color: '#16a34a', isDone: true },
];

export function createProject(name: string, color: string): Id {
  const id = uid();
  update((d) => {
    d.projects.push({
      id,
      name,
      description: '',
      color,
      favorite: false,
      sortOrder: d.projects.length,
      createdAt: now(),
    });
    DEFAULT_STATUSES.forEach((s, i) => {
      d.statuses.push({
        id: uid(),
        projectId: id,
        name: t(data.settings.language, s.nameKey),
        color: s.color,
        sortOrder: i,
        isDone: s.isDone,
      });
    });
  });
  return id;
}

export function updateProject(id: Id, patch: Partial<Project>) {
  update((d) => {
    const p = d.projects.find((x) => x.id === id);
    if (p) Object.assign(p, patch);
  });
}

export function deleteProject(id: Id) {
  update((d) => {
    const taskIds = new Set(
      d.tasks.filter((t) => t.projectId === id).map((t) => t.id),
    );
    d.projects = d.projects.filter((p) => p.id !== id);
    d.tasks = d.tasks.filter((t) => t.projectId !== id);
    d.statuses = d.statuses.filter((s) => s.projectId !== id);
    d.tags = d.tags.filter((t) => t.projectId !== id);
    d.milestones = d.milestones.filter((m) => m.projectId !== id);
    d.dependencies = d.dependencies.filter(
      (dep) => !taskIds.has(dep.predecessorId) && !taskIds.has(dep.successorId),
    );
    d.reminders = d.reminders.filter((r) => !taskIds.has(r.taskId));
    d.docTaskLinks = d.docTaskLinks.filter((l) => !taskIds.has(l.taskId));
    d.attachments = d.attachments.filter((a) => !taskIds.has(a.taskId));
  });
}

// ---------- ステータス ----------

export function createStatus(projectId: Id, name: string, color: string) {
  update((d) => {
    const count = d.statuses.filter((s) => s.projectId === projectId).length;
    d.statuses.push({
      id: uid(),
      projectId,
      name,
      color,
      sortOrder: count,
      isDone: false,
    });
  });
}

export function updateStatus(id: Id, patch: Partial<TaskStatus>) {
  update((d) => {
    const s = d.statuses.find((x) => x.id === id);
    if (s) Object.assign(s, patch);
  });
}

/** ステータス削除。所属タスクは残りの先頭ステータスへ移す。最後の1つは削除不可。 */
export function deleteStatus(id: Id): boolean {
  const status = data.statuses.find((s) => s.id === id);
  if (!status) return false;
  const siblings = data.statuses
    .filter((s) => s.projectId === status.projectId && s.id !== id)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (siblings.length === 0) return false;
  update((d) => {
    d.tasks.forEach((t) => {
      if (t.statusId === id) t.statusId = siblings[0].id;
    });
    d.statuses = d.statuses.filter((s) => s.id !== id);
  });
  return true;
}

// ---------- タスク ----------

export interface NewTaskInput {
  projectId: Id;
  parentId: Id | null;
  title: string;
  statusId?: Id;
  priority?: Priority;
  startDate?: string | null;
  dueDate?: string | null;
  description?: string;
}

function insertTask(d: AppData, input: NewTaskInput, id: Id): boolean {
  const projectStatuses = d.statuses
    .filter((s) => s.projectId === input.projectId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const statusId = input.statusId ?? projectStatuses[0]?.id;
  if (!statusId) return false;
  const siblings = d.tasks.filter(
    (t) => t.projectId === input.projectId && t.parentId === input.parentId,
  );
  d.tasks.push({
    id,
    projectId: input.projectId,
    parentId: input.parentId,
    title: input.title,
    description: input.description ?? '',
    statusId,
    priority: input.priority ?? 'medium',
    startDate: input.startDate ?? null,
    dueDate: input.dueDate ?? null,
    progress: 0,
    estimateHours: null,
    tagIds: [],
    sortOrder: siblings.length,
    createdAt: now(),
    updatedAt: now(),
  });
  return true;
}

export function createTask(input: NewTaskInput): Id {
  const id = uid();
  update((draft) => { insertTask(draft, input, id); });
  return id;
}

/** 依頼の受領記録とタスクを、同じ SQLite スナップショットに保存する。 */
export function importVaultTask(input: NewTaskInput, receipt: string) {
  if (data.settings.vaultTaskReceipts?.includes(receipt)) return false;
  update((draft) => {
    if (input.projectId === UNCLASSIFIED_PROJECT_ID && !draft.statuses.some((s) => s.projectId === input.projectId)) {
      draft.statuses.push(...DEFAULT_STATUSES.map((status, sortOrder) => ({
        id: `${UNCLASSIFIED_PROJECT_ID}:${sortOrder}`, projectId: input.projectId,
        name: t(draft.settings.language, status.nameKey), color: status.color, isDone: status.isDone, sortOrder,
      })));
    }
    if (!insertTask(draft, input, uid())) throw new Error('No status available for the task');
    draft.settings.vaultTaskReceipts = [...(draft.settings.vaultTaskReceipts ?? []), receipt];
  });
  return true;
}

/**
 * タスクを複製する。同じプロジェクト・親・ステータス・優先度・日程・進捗・
 * 見積もり・タグを引き継ぎ、タイトル末尾に suffix を付ける。
 * サブタスク・依存関係・リマインダー・添付ファイルは複製しない。対象がなければ null。
 */
export function duplicateTask(id: Id, suffix: string): Id | null {
  const source = data.tasks.find((t) => t.id === id);
  if (!source) return null;
  const newId = uid();
  update((d) => {
    const original = d.tasks.find((t) => t.id === id);
    if (!original) return;
    const siblings = d.tasks.filter(
      (t) => t.projectId === original.projectId && t.parentId === original.parentId,
    );
    d.tasks.push(buildDuplicateTask(original, newId, suffix, siblings.length, now()));
  });
  return newId;
}

/**
 * タスク更新。parentId を変更する場合は循環（自分自身・子孫を親にする）を拒否する。
 * 拒否した場合は false を返す。
 */
export function updateTask(id: Id, patch: Partial<Task>): boolean {
  if (patch.parentId !== undefined && patch.parentId !== null) {
    const forbidden = selfAndDescendantIds(data.tasks, id);
    if (forbidden.has(patch.parentId)) return false;
  }
  const dateChanged = patch.startDate !== undefined || patch.dueDate !== undefined;
  update((d) => {
    const t = d.tasks.find((x) => x.id === id);
    if (!t) return;
    Object.assign(t, patch);
    t.updatedAt = now();
    if (dateChanged && autoRescheduleEnabled(d)) propagateReschedule(d, id);
  });
  return true;
}

/** タスクと子孫を削除し、関連する依存・リマインダー・ドキュメントリンクも消す。 */
export function deleteTask(id: Id) {
  update((d) => {
    const ids = selfAndDescendantIds(d.tasks, id);
    d.tasks = d.tasks.filter((t) => !ids.has(t.id));
    d.dependencies = d.dependencies.filter(
      (dep) => !ids.has(dep.predecessorId) && !ids.has(dep.successorId),
    );
    d.reminders = d.reminders.filter((r) => !ids.has(r.taskId));
    d.docTaskLinks = d.docTaskLinks.filter((l) => !ids.has(l.taskId));
    d.attachments = d.attachments.filter((a) => !ids.has(a.taskId));
  });
}

/**
 * カンバンのドラッグ＆ドロップ用。タスクを指定ステータスの指定位置へ移動し、
 * そのステータス内の sortOrder を振り直して保存する。
 * beforeTaskId が null なら末尾へ。
 */
export function moveTask(taskId: Id, statusId: Id, beforeTaskId: Id | null) {
  const current = data.tasks.find((task) => task.id === taskId);
  if (!current || beforeTaskId === taskId ||
      !data.statuses.some((status) => status.id === statusId && status.projectId === current.projectId)) return;
  update((d) => {
    const task = d.tasks.find((t) => t.id === taskId);
    if (!task) return;
    task.statusId = statusId;
    task.updatedAt = now();
    const column = d.tasks
      .filter(
        (t) =>
          t.projectId === task.projectId &&
          t.statusId === statusId &&
          t.id !== taskId,
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
    let insertAt = column.length;
    if (beforeTaskId) {
      const idx = column.findIndex((t) => t.id === beforeTaskId);
      if (idx >= 0) insertAt = idx;
    }
    column.splice(insertAt, 0, task);
    column.forEach((t, i) => {
      t.sortOrder = i;
    });
  });
}


// ---------- 依存関係 ----------

/** 依存関係を追加する。循環・重複の場合は false。 */
export function addDependency(predecessorId: Id, successorId: Id): boolean {
  if (
    data.dependencies.some(
      (dep) =>
        dep.predecessorId === predecessorId && dep.successorId === successorId,
    )
  ) {
    return false;
  }
  if (wouldCreateDependencyCycle(data, predecessorId, successorId)) {
    return false;
  }
  update((d) => {
    d.dependencies.push({ id: uid(), predecessorId, successorId });
    if (autoRescheduleEnabled(d)) propagateReschedule(d, predecessorId);
  });
  return true;
}

export function deleteDependency(id: Id) {
  update((d) => {
    d.dependencies = d.dependencies.filter((dep) => dep.id !== id);
  });
}

// ---------- タグ ----------

export function createTag(name: string, color: string, projectId: Id): Id {
  const existing = data.tags.find((t) => t.name === name && t.projectId === projectId);
  if (existing) return existing.id;
  const id = uid();
  update((d) => {
    d.tags.push({ id, projectId, name, color });
  });
  return id;
}

export function deleteTag(id: Id) {
  update((d) => {
    d.tags = d.tags.filter((t) => t.id !== id);
    d.tasks.forEach((t) => {
      t.tagIds = t.tagIds.filter((x) => x !== id);
    });
  });
}

export type { Tag };

// ---------- マイルストーン ----------

export function createMilestone(projectId: Id, name: string, date: string) {
  update((d) => {
    d.milestones.push({ id: uid(), projectId, name, date });
  });
}

export function deleteMilestone(id: Id) {
  update((d) => {
    d.milestones = d.milestones.filter((m) => m.id !== id);
  });
}

export type { Milestone };

// ---------- リマインダー（アプリ内通知のみ。OS通知は未実装） ----------

export function createReminder(taskId: Id, remindAt: string) {
  if (!data.tasks.some((task) => task.id === taskId) || !Number.isFinite(Date.parse(remindAt))) return;
  update((d) => {
    d.reminders.push({ id: uid(), taskId, remindAt, status: 'scheduled',
      acknowledgedAt: null, snoozeCount: 0, missedWhileClosed: false });
  });
}

export function deleteReminder(id: Id) {
  update((d) => {
    d.reminders = d.reminders.filter((r) => r.id !== id);
  });
}

export function acknowledgeReminder(id: Id) {
  const reminder = data.reminders.find((r) => r.id === id);
  if (!reminder || reminder.status === 'acknowledged') return;
  update((d) => {
    const r = d.reminders.find((x) => x.id === id);
    if (r) {
      r.status = 'acknowledged';
      r.acknowledgedAt = now();
    }
  });
}

export type Snooze = '10m' | '1h' | 'tomorrow';

export function snoozeReminder(id: Id, delay: Snooze, current = new Date()) {
  const reminder = data.reminders.find((r) => r.id === id);
  if (!reminder || reminder.status === 'acknowledged') return;
  const next = new Date(current);
  if (delay === 'tomorrow') {
    next.setDate(next.getDate() + 1);
    next.setHours(9, 0, 0, 0);
  } else {
    next.setTime(current.getTime() + (delay === '10m' ? 10 : 60) * 60_000);
  }
  update((d) => {
    const r = d.reminders.find((item) => item.id === id);
    if (!r) return;
    r.remindAt = next.toISOString();
    r.status = 'scheduled';
    r.snoozeCount += 1;
    r.missedWhileClosed = false;
  });
}

export function collectDueReminders(time: number, missedWhileClosed: boolean): Reminder[] {
  const ids = new Set(data.reminders.filter((r) =>
    r.status === 'scheduled' && Date.parse(r.remindAt) <= time).map((r) => r.id));
  if (!ids.size) return [];
  update((d) => {
    for (const reminder of d.reminders) {
      if (!ids.has(reminder.id)) continue;
      reminder.status = 'notified';
      reminder.missedWhileClosed = missedWhileClosed;
    }
  });
  return data.reminders.filter((r) => ids.has(r.id) && r.status === 'notified');
}


export type { Reminder };

// ---------- ドキュメント（情報・アイデアハブ） ----------

export function createFolder(name: string): Id {
  const id = uid();
  update((d) => {
    d.folders.push({ id, name, sortOrder: d.folders.length });
  });
  return id;
}

export function deleteFolder(id: Id) {
  update((d) => {
    d.folders = d.folders.filter((f) => f.id !== id);
    d.documents.forEach((doc) => {
      if (doc.folderId === id) doc.folderId = null;
    });
  });
}

export function createDocument(
  folderId: Id | null,
  title: string,
  format: DocumentFormat,
): Id {
  const id = uid();
  update((d) => {
    d.documents.push({
      id,
      folderId,
      title,
      format,
      body: '',
      createdAt: now(),
      updatedAt: now(),
    });
  });
  return id;
}

export function updateDocument(id: Id, patch: Partial<AppDocument>) {
  update((d) => {
    const doc = d.documents.find((x) => x.id === id);
    if (!doc) return;
    Object.assign(doc, patch);
    doc.updatedAt = now();
  });
}

export function putVaultNote(
  note: Pick<AppDocument, 'title' | 'body'> & { folderName: string; format?: DocumentFormat },
  id: Id, updateFolder: boolean,
): AppDocument {
  update((draft) => {
    const existing = draft.documents.find((doc) => doc.id === id);
    let folderId = existing?.folderId ?? null;
    if (!existing || updateFolder) {
      let folder = draft.folders.find((item) => item.name === note.folderName);
      if (!folder && note.folderName) {
        folder = { id: uid(), name: note.folderName, sortOrder: draft.folders.length };
        draft.folders.push(folder);
      }
      folderId = folder?.id ?? null;
    }
    const timestamp = now();
    const fields = { title: note.title, body: note.body, folderId, updatedAt: timestamp };
    if (existing) Object.assign(existing, fields, note.format ? { format: note.format } : {});
    else draft.documents.push({ id, ...fields, format: note.format ?? 'markdown', createdAt: timestamp });
  });
  return data.documents.find((doc) => doc.id === id)!;
}

export function deleteDocument(id: Id) {
  update((d) => {
    d.documents = d.documents.filter((doc) => doc.id !== id);
    d.docTaskLinks = d.docTaskLinks.filter((l) => l.documentId !== id);
  });
}

export function linkDocTask(documentId: Id, taskId: Id) {
  if (
    data.docTaskLinks.some(
      (l) => l.documentId === documentId && l.taskId === taskId,
    )
  ) {
    return;
  }
  update((d) => {
    d.docTaskLinks.push({ id: uid(), documentId, taskId });
  });
}

export function unlinkDocTask(linkId: Id) {
  update((d) => {
    d.docTaskLinks = d.docTaskLinks.filter((l) => l.id !== linkId);
  });
}


// ---------- 保存済みビュー ----------

export type NewSavedView = Omit<SavedView, 'id' | 'sortOrder' | 'createdAt'>;

export function createSavedView(input: NewSavedView): Id {
  const id = uid();
  update((d) => {
    d.savedViews.push({ ...input, id, sortOrder: d.savedViews.length, createdAt: now() });
  });
  return id;
}

export function renameSavedView(id: Id, name: string) {
  update((d) => {
    const v = d.savedViews.find((x) => x.id === id);
    if (v && name.trim()) v.name = name.trim();
  });
}

export function deleteSavedView(id: Id) {
  update((d) => {
    d.savedViews = d.savedViews.filter((v) => v.id !== id);
  });
}

export type { SavedView };

// ---------- 添付ファイル ----------

export { MAX_ATTACHMENT_BYTES, MAX_TOTAL_ATTACHMENT_BYTES } from './logic';
export type { AttachmentError } from './logic';

export interface NewAttachmentInput {
  fileName: string;
  mimeType: string;
  size: number;
  dataBase64: string;
}

/**
 * 添付ファイルを追加する。上限超過・タスク不在の場合は理由を返し、追加しない。
 * 実体は base64 でスナップショット内に保持する（types.ts の Attachment 参照）。
 */
export function addAttachment(
  taskId: Id,
  input: NewAttachmentInput,
): AttachmentError | null {
  if (!data.tasks.some((task) => task.id === taskId)) return 'taskNotFound';
  const limitError = checkAttachmentLimits(data.attachments, input.size);
  if (limitError) return limitError;
  update((d) => {
    d.attachments.push({
      id: uid(),
      taskId,
      fileName: input.fileName,
      mimeType: input.mimeType || 'application/octet-stream',
      size: input.size,
      dataBase64: input.dataBase64,
      createdAt: now(),
    });
  });
  return null;
}

export function deleteAttachment(id: Id) {
  update((d) => {
    d.attachments = d.attachments.filter((a) => a.id !== id);
  });
}

export type { Attachment };

// ---------- 設定 ----------

export function updateSettings(patch: Partial<AppData['settings']>) {
  update((d) => {
    Object.assign(d.settings, patch);
  });
}

// ---------- バックアップ ----------

export function exportJson(): string {
  return JSON.stringify(data, null, 2);
}

/** JSON バックアップから復元する。形式が不正なら false。 */
export function importJson(json: string): boolean {
  try {
    const restored = readBackup(JSON.parse(json));
    if (data.settings.vaultTaskReceipts) {
      restored.settings.vaultTaskReceipts = [...new Set([
        ...data.settings.vaultTaskReceipts, ...(restored.settings.vaultTaskReceipts ?? []),
      ])];
    }
    data = restored;
    emit();
    return true;
  } catch {
    return false;
  }
}

// ---------- ローカル簡易分解（AIプロバイダー未接続） ----------

/** 分解結果を確認後に一括作成する（親タスクのサブタスクとして）。 */
export function createSubtasksBulk(parentId: Id, items: DecompositionItem[]) {
  const parent = data.tasks.find((t) => t.id === parentId);
  if (!parent) return;
  update((d) => {
    const siblings = d.tasks.filter((t) => t.parentId === parentId);
    items.forEach((item, i) => {
      d.tasks.push({
        id: uid(),
        projectId: parent.projectId,
        parentId,
        title: item.title,
        description: '',
        statusId: parent.statusId,
        priority: parent.priority,
        startDate: null,
        dueDate: null,
        progress: 0,
        estimateHours: item.estimateHours,
        tagIds: [],
        sortOrder: siblings.length + i,
        createdAt: now(),
        updatedAt: now(),
      });
    });
  });
}
