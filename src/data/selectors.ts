import type { AppData, Id, Priority, Task, TaskStatus } from '../types';
import { UNCLASSIFIED_PROJECT_ID } from '../types';
import type { Scope, UiState } from '../uiState';

export const PRIORITY_ORDER: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export const PRIORITY_COLORS: Record<Priority, string> = {
  urgent: '#dc2626',
  high: '#ea580c',
  medium: '#ca8a04',
  low: '#6b7280',
};

export function projectStatuses(data: AppData, projectId: Id): TaskStatus[] {
  return data.statuses
    .filter((s) => s.projectId === projectId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function isTaskDone(data: AppData, task: Task): boolean {
  const status = data.statuses.find((s) => s.id === task.statusId);
  return status?.isDone ?? false;
}

export function todayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** スコープに応じたタスク一覧（全ビュー共通データからの絞り込み）。 */
export function scopedTasks(data: AppData, scope: Scope): Task[] {
  switch (scope.kind) {
    case 'project':
      return data.tasks.filter((t) => t.projectId === scope.projectId);
    case 'favorites': {
      const favIds = new Set(
        data.projects.filter((p) => p.favorite).map((p) => p.id),
      );
      return data.tasks.filter((t) => favIds.has(t.projectId));
    }
    case 'inbox':
      // インボックス：期限未設定かつ未完了のタスク
      return data.tasks.filter((t) => (t.projectId === UNCLASSIFIED_PROJECT_ID || !t.dueDate) && !isTaskDone(data, t));
    case 'myTasks':
    case 'home':
    case 'all':
    default:
      return data.tasks;
  }
}

/** フィルター・ソート適用（ツールバー共通）。 */
export function applyFilterSort(
  data: AppData,
  tasks: Task[],
  ui: UiState,
): Task[] {
  let result = tasks;
  if (ui.filterStatusId) {
    result = result.filter((t) => t.statusId === ui.filterStatusId);
  }
  if (ui.filterPriority) {
    result = result.filter((t) => t.priority === ui.filterPriority);
  }
  if (ui.filterTagId) {
    result = result.filter((t) => t.tagIds.includes(ui.filterTagId as Id));
  }
  if (ui.dueFrom) {
    result = result.filter((t) => t.dueDate !== null && t.dueDate >= (ui.dueFrom as string));
  }
  if (ui.dueTo) {
    result = result.filter((t) => t.dueDate !== null && t.dueDate <= (ui.dueTo as string));
  }
  const sorted = [...result];
  switch (ui.sortKey) {
    case 'dueDate':
      sorted.sort((a, b) =>
        (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31'),
      );
      break;
    case 'priority':
      sorted.sort(
        (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority],
      );
      break;
    case 'title':
      sorted.sort((a, b) => a.title.localeCompare(b.title));
      break;
    case 'progress':
      sorted.sort((a, b) => b.progress - a.progress);
      break;
    default:
      sorted.sort((a, b) => a.sortOrder - b.sortOrder);
  }
  void data;
  return sorted;
}

export function childrenOf(tasks: Task[], parentId: Id | null): Task[] {
  return tasks
    .filter((t) => t.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function statusName(data: AppData, statusId: Id): string {
  return data.statuses.find((s) => s.id === statusId)?.name ?? '-';
}

export function projectName(data: AppData, projectId: Id): string {
  return data.projects.find((p) => p.id === projectId)?.name ?? '-';
}
