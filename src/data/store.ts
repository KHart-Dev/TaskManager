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
  emptyData,
} from '../types';
import { t } from '../i18n';

const STORAGE_KEY = 'lattice-data-v2';
const LEGACY_STORAGE_KEYS = ['lattice-data-v1', 'taskmanager-data-v1'];
let webNeedsMigration = false;

function readBackup(parsed: Partial<Omit<AppData, 'version' | 'reminders'>> & {
  version?: number;
  reminders?: unknown[];
}): AppData {
  const defaults = emptyData();
  if (![1, 2].includes(parsed?.version ?? 0) || !Array.isArray(parsed.projects) || !Array.isArray(parsed.tasks)) {
    throw new Error('Unsupported Lattice backup');
  }
  const snapshot = { ...defaults, ...parsed };
  if (!Array.isArray(snapshot.savedViews)) snapshot.savedViews = [];
  if (!Array.isArray(snapshot.attachments)) snapshot.attachments = [];
  for (const key of Object.keys(defaults) as Array<keyof AppData>) {
    if (Array.isArray(defaults[key]) && !Array.isArray(snapshot[key])) {
      throw new Error(`Invalid collection: ${key}`);
    }
  }
  if (!['light', 'dark'].includes(snapshot.settings?.theme) ||
      !['ja', 'en'].includes(snapshot.settings?.language)) {
    throw new Error('Invalid Lattice settings');
  }
  const reminders = snapshot.reminders.map((value): Reminder => {
    const reminder = value as Partial<Reminder> & { notified?: boolean };
    if (!reminder || typeof reminder.id !== 'string' || typeof reminder.taskId !== 'string' ||
        typeof reminder.remindAt !== 'string' || !Number.isFinite(Date.parse(reminder.remindAt))) {
      throw new Error('Invalid reminder');
    }
    const { id, taskId, remindAt, status, acknowledgedAt, snoozeCount, missedWhileClosed } = reminder;
    if (parsed.version === 1 && typeof reminder.notified === 'boolean') {
      return { id, taskId, remindAt, status: reminder.notified ? 'acknowledged' : 'scheduled',
        acknowledgedAt: null, snoozeCount: 0, missedWhileClosed: false };
    }
    if ((status !== 'scheduled' && status !== 'notified' && status !== 'acknowledged') ||
        (acknowledgedAt !== null && (typeof acknowledgedAt !== 'string' || !Number.isFinite(Date.parse(acknowledgedAt)))) ||
        typeof snoozeCount !== 'number' || !Number.isSafeInteger(snoozeCount) || snoozeCount < 0 ||
        typeof missedWhileClosed !== 'boolean') {
      throw new Error('Invalid reminder state');
    }
    return { id, taskId, remindAt, status, acknowledgedAt, snoozeCount, missedWhileClosed };
  });
  // 旧データには savedViews / settings.autoReschedule が無い場合があるため補完する。
  const savedViews = (Array.isArray(snapshot.savedViews) ? snapshot.savedViews : [])
    .filter((v): v is SavedView =>
      !!v && typeof v.id === 'string' && typeof v.name === 'string' &&
      typeof v.view === 'string' && typeof v.scopeKind === 'string')
    .map((v) => ({
      id: v.id, name: v.name, scopeKind: v.scopeKind,
      projectId: v.projectId ?? null, view: v.view,
      filterStatusId: v.filterStatusId ?? null,
      filterPriority: v.filterPriority ?? null,
      filterTagId: v.filterTagId ?? null,
      dueFrom: v.dueFrom ?? null, dueTo: v.dueTo ?? null,
      sortKey: v.sortKey ?? 'sortOrder',
      sortOrder: typeof v.sortOrder === 'number' ? v.sortOrder : 0,
      createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
    }));
  // 旧データには attachments が無い場合があるため補完し、不正な要素は除外する。
  const attachments = (Array.isArray(snapshot.attachments) ? snapshot.attachments : [])
    .filter((a): a is Attachment =>
      !!a && typeof a.id === 'string' && typeof a.taskId === 'string' &&
      typeof a.fileName === 'string' && typeof a.dataBase64 === 'string')
    .map((a) => ({
      id: a.id, taskId: a.taskId, fileName: a.fileName,
      mimeType: typeof a.mimeType === 'string' ? a.mimeType : 'application/octet-stream',
      size: typeof a.size === 'number' && a.size >= 0 ? a.size : 0,
      dataBase64: a.dataBase64,
      createdAt: typeof a.createdAt === 'string' ? a.createdAt : '',
    }));
  const settings = { ...snapshot.settings };
  if (typeof settings.autoReschedule !== 'boolean') settings.autoReschedule = true;
  const migrated: AppData = { ...snapshot, version: 2, reminders, savedViews, attachments, settings };
  acknowledgeCompletedTaskReminders(migrated);
  return migrated;
}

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

export function waitForSave(): Promise<boolean> {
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

function emit() {
  persist();
  listeners.forEach((l) => l());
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
}

export function createTask(input: NewTaskInput): Id {
  const id = uid();
  update((d) => {
    const projectStatuses = d.statuses
      .filter((s) => s.projectId === input.projectId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const statusId = input.statusId ?? projectStatuses[0]?.id;
    if (!statusId) return;
    const siblings = d.tasks.filter(
      (t) => t.projectId === input.projectId && t.parentId === input.parentId,
    );
    d.tasks.push({
      id,
      projectId: input.projectId,
      parentId: input.parentId,
      title: input.title,
      description: '',
      statusId,
      priority: input.priority ?? 'medium',
      startDate: null,
      dueDate: null,
      progress: 0,
      estimateHours: null,
      tagIds: [],
      sortOrder: siblings.length,
      createdAt: now(),
      updatedAt: now(),
    });
  });
  return id;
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
    d.tasks.push({
      ...original,
      id: newId,
      title: `${original.title}${suffix}`,
      tagIds: [...original.tagIds],
      sortOrder: siblings.length,
      createdAt: now(),
      updatedAt: now(),
    });
  });
  return newId;
}

/** 自分自身と子孫のID集合。親子循環防止に使う。 */
export function selfAndDescendantIds(tasks: Task[], rootId: Id): Set<Id> {
  const result = new Set<Id>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of tasks) {
      if (t.parentId && result.has(t.parentId) && !result.has(t.id)) {
        result.add(t.id);
        changed = true;
      }
    }
  }
  return result;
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


// ---------- 自動再スケジュール（依存関係 FS） ----------

const DAY_MS = 24 * 3600 * 1000;

function parseDay(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

function formatDay(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * rootId の後続タスクへ日程を伝播する（FS: 先行の期限日の翌日以降に後続開始）。
 * 後続の開始日が先行の期限日以前なら、開始日を期限日の翌日へ移動し、
 * 期間（開始〜期限）を保って期限もずらす。連鎖的に伝播する。
 * 日付未設定のタスクは対象外。rootId 自身（手動変更したタスク）は動かさない。
 * 循環依存は addDependency で防止済みだが、念のため反復回数に上限を設ける。
 */
function propagateReschedule(d: AppData, rootId: Id) {
  const byId = new Map(d.tasks.map((t) => [t.id, t]));
  // root から到達可能な後続だけを対象にする
  const reachable = new Set<Id>();
  const stack: Id[] = [rootId];
  while (stack.length > 0) {
    const current = stack.pop() as Id;
    for (const dep of d.dependencies) {
      if (dep.predecessorId === current && !reachable.has(dep.successorId)) {
        reachable.add(dep.successorId);
        stack.push(dep.successorId);
      }
    }
  }
  reachable.delete(rootId);
  if (reachable.size === 0) return;
  for (let iter = 0; iter <= reachable.size; iter++) {
    let changed = false;
    for (const dep of d.dependencies) {
      if (!reachable.has(dep.successorId)) continue;
      const pred = byId.get(dep.predecessorId);
      const succ = byId.get(dep.successorId);
      if (!pred?.dueDate || !succ?.startDate) continue;
      const earliestStart = parseDay(pred.dueDate) + DAY_MS;
      const start = parseDay(succ.startDate);
      if (start >= earliestStart) continue;
      const shift = earliestStart - start;
      succ.startDate = formatDay(start + shift);
      if (succ.dueDate) succ.dueDate = formatDay(parseDay(succ.dueDate) + shift);
      succ.updatedAt = now();
      changed = true;
    }
    if (!changed) break;
  }
}

function autoRescheduleEnabled(d: AppData): boolean {
  return d.settings.autoReschedule !== false;
}

// ---------- 依存関係 ----------

/** 依存追加で循環が生じるか（successor から predecessor へ到達できるか）。 */
export function wouldCreateDependencyCycle(
  d: AppData,
  predecessorId: Id,
  successorId: Id,
): boolean {
  if (predecessorId === successorId) return true;
  const visited = new Set<Id>();
  const stack: Id[] = [successorId];
  while (stack.length > 0) {
    const current = stack.pop() as Id;
    if (current === predecessorId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const dep of d.dependencies) {
      if (dep.predecessorId === current) stack.push(dep.successorId);
    }
  }
  return false;
}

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

export function createTag(name: string, color: string): Id {
  const existing = data.tags.find((t) => t.name === name);
  if (existing) return existing.id;
  const id = uid();
  update((d) => {
    d.tags.push({ id, name, color });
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

function acknowledgeCompletedTaskReminders(draft: AppData) {
  if (!draft.reminders.some((r) => r.status !== 'acknowledged')) return;
  const doneStatuses = new Set(draft.statuses.filter((status) => status.isDone).map((status) => status.id));
  const doneTasks = new Set(draft.tasks.filter((task) => doneStatuses.has(task.statusId)).map((task) => task.id));
  for (const reminder of draft.reminders) {
    if (reminder.status === 'acknowledged' || !doneTasks.has(reminder.taskId)) continue;
    reminder.status = 'acknowledged';
    reminder.acknowledgedAt = now();
  }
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

/** 添付ファイルの上限。スナップショット肥大化防止のため。 */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 1ファイル 5MB
export const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 合計 20MB

export type AttachmentError = 'tooLarge' | 'totalTooLarge' | 'taskNotFound';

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
  if (input.size > MAX_ATTACHMENT_BYTES) return 'tooLarge';
  const total = data.attachments.reduce((sum, a) => sum + a.size, 0);
  if (total + input.size > MAX_TOTAL_ATTACHMENT_BYTES) return 'totalTooLarge';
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
    data = readBackup(JSON.parse(json));
    emit();
    return true;
  } catch {
    return false;
  }
}

// ---------- ローカル簡易分解（AIプロバイダー未接続） ----------

export interface DecompositionItem {
  title: string;
  estimateHours: number | null;
}

/**
 * AI プロバイダー未接続のため、入力テキストを行分割してサブタスク候補にする
 * ローカル簡易分解。末尾の「(2h)」「（2時間）」形式は見積もりとして解釈する。
 * これは AI による分解ではない。
 */
export function decomposeLocally(text: string): DecompositionItem[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s\-*・\d.)）]+/, '').trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const match = line.match(/[（(]\s*(\d+(?:\.\d+)?)\s*(?:h|時間)\s*[）)]\s*$/i);
      if (match) {
        return {
          title: line.slice(0, match.index).trim(),
          estimateHours: Number(match[1]),
        };
      }
      return { title: line, estimateHours: null };
    })
    .filter((item) => item.title.length > 0);
}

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
