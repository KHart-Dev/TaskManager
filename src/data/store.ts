// データアクセス層。
// 現在は localStorage に永続化する。将来 Tauri + SQLite へ移行する際は、
// このファイルの load/save と各操作を Rust コマンド呼び出しに差し替える想定。
// UI コンポーネントはこのモジュール経由でのみデータに触れる。
import { useSyncExternalStore } from 'react';
import {
  AppData,
  AppDocument,
  DocumentFormat,
  Id,
  Milestone,
  Priority,
  Project,
  Reminder,
  Tag,
  Task,
  TaskStatus,
  emptyData,
} from '../types';

const STORAGE_KEY = 'lattice-data-v1';
const LEGACY_STORAGE_KEY = 'taskmanager-data-v1'; // 旧名TaskManager時代のキー（移行用）

function load(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return emptyData();
    const parsed = JSON.parse(raw) as AppData;
    if (parsed.version !== 1) return emptyData();
    return { ...emptyData(), ...parsed };
  } catch {
    return emptyData();
  }
}

let data: AppData = load();
const listeners = new Set<() => void>();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // 保存失敗（容量超過等）は握りつぶさずコンソールに出す。
    console.error('Failed to persist data to localStorage');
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

const DEFAULT_STATUSES: Array<{ name: string; color: string; isDone: boolean }> = [
  { name: '未着手', color: '#6b7280', isDone: false },
  { name: '進行中', color: '#2563eb', isDone: false },
  { name: 'レビュー', color: '#d97706', isDone: false },
  { name: '完了', color: '#16a34a', isDone: true },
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
        name: s.name,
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
  update((d) => {
    const t = d.tasks.find((x) => x.id === id);
    if (!t) return;
    Object.assign(t, patch);
    t.updatedAt = now();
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
  update((d) => {
    d.reminders.push({ id: uid(), taskId, remindAt, notified: false });
  });
}

export function deleteReminder(id: Id) {
  update((d) => {
    d.reminders = d.reminders.filter((r) => r.id !== id);
  });
}

export function markReminderNotified(id: Id) {
  update((d) => {
    const r = d.reminders.find((x) => x.id === id);
    if (r) r.notified = true;
  });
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
    const parsed = JSON.parse(json) as AppData;
    if (parsed.version !== 1 || !Array.isArray(parsed.projects) || !Array.isArray(parsed.tasks)) {
      return false;
    }
    data = { ...emptyData(), ...parsed };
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
