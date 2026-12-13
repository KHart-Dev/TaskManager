// ブラウザ・Tauri に依存しない純粋ロジック。
// store.ts から切り出し、node の単体テスト（tests/）で直接検証できるようにする。
import type {
  AppData,
  Attachment,
  Id,
  Reminder,
  SavedView,
  Tag,
  Task,
} from '../types.ts';
import { emptyData } from '../types.ts';

function now(): string {
  return new Date().toISOString();
}

export function acknowledgeCompletedTaskReminders(draft: AppData) {
  if (!draft.reminders.some((r) => r.status !== 'acknowledged')) return;
  const doneStatuses = new Set(draft.statuses.filter((status) => status.isDone).map((status) => status.id));
  const doneTasks = new Set(draft.tasks.filter((task) => doneStatuses.has(task.statusId)).map((task) => task.id));
  for (const reminder of draft.reminders) {
    if (reminder.status === 'acknowledged' || !doneTasks.has(reminder.taskId)) continue;
    reminder.status = 'acknowledged';
    reminder.acknowledgedAt = now();
  }
}

/**
 * タグをプロジェクトごとに分ける移行。
 * 旧データの共有タグは、使用しているプロジェクトへ割り当てる。
 * 複数プロジェクトで使われているタグはプロジェクトごとに複製し、
 * 各タスクの参照を複製側へ付け替える。未使用タグは未割り当て（null）のまま残す。
 */
function scopeTagsToProjects(
  tags: Tag[],
  tasks: Task[],
  savedViews: SavedView[],
): { tags: Tag[]; tasks: Task[] } {
  const projectsUsing = new Map<Id, Id[]>();
  for (const task of tasks) {
    for (const tagId of task.tagIds ?? []) {
      const list = projectsUsing.get(tagId) ?? [];
      if (!list.includes(task.projectId)) list.push(task.projectId);
      projectsUsing.set(tagId, list);
    }
  }
  const existingIds = new Set(tags.map((t) => t.id));
  const remap = new Map<string, Id>(); // `${tagId}\0${projectId}` -> 付け替え先タグID
  const scopedTags: Tag[] = [];
  for (const tag of tags) {
    const using = projectsUsing.get(tag.id) ?? [];
    const primary = tag.projectId ?? using[0] ?? null;
    scopedTags.push({ ...tag, projectId: primary });
    for (const projectId of using) {
      if (projectId === primary) continue;
      let cloneId = `${tag.id}__${projectId}`;
      while (existingIds.has(cloneId)) cloneId += '_';
      existingIds.add(cloneId);
      scopedTags.push({ ...tag, id: cloneId, projectId });
      remap.set(`${tag.id}\0${projectId}`, cloneId);
    }
  }
  if (remap.size === 0) return { tags: scopedTags, tasks };
  const scopedTasks = tasks.map((task) => ({
    ...task,
    tagIds: [...new Set((task.tagIds ?? []).map(
      (tagId) => remap.get(`${tagId}\0${task.projectId}`) ?? tagId,
    ))],
  }));
  for (const view of savedViews) {
    if (view.projectId && view.filterTagId) {
      view.filterTagId = remap.get(`${view.filterTagId}\0${view.projectId}`) ?? view.filterTagId;
    }
  }
  return { tags: scopedTags, tasks: scopedTasks };
}

/** JSONバックアップ／保存スナップショットを読み、旧形式を現行形式へ移行する。 */
export function readBackup(parsed: Partial<Omit<AppData, 'version' | 'reminders'>> & {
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
  // 初期版の Vault 連携で設定された停止フラグを、保存・復元時に除去する。
  const { vaultLocalOnly: _legacyLocalOnly, ...settings } = snapshot.settings as AppData['settings'] & {
    vaultLocalOnly?: boolean;
  };
  if (typeof settings.autoReschedule !== 'boolean') settings.autoReschedule = true;
  if (settings.vaultTaskReceipts !== undefined) {
    settings.vaultTaskReceipts = Array.isArray(settings.vaultTaskReceipts)
      ? settings.vaultTaskReceipts.filter((receipt) => typeof receipt === 'string')
      : [];
  }
  const { tags, tasks } = scopeTagsToProjects(snapshot.tags, snapshot.tasks, savedViews);
  const migrated: AppData = { ...snapshot, version: 2, reminders, savedViews, attachments, settings, tags, tasks };
  acknowledgeCompletedTaskReminders(migrated);
  return migrated;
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
export function propagateReschedule(d: AppData, rootId: Id) {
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

export function autoRescheduleEnabled(d: AppData): boolean {
  return d.settings.autoReschedule !== false;
}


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


// ---------- タスク複製 ----------

/** 複製タスクの実体を作る。サブタスク・依存・リマインダー・添付は複製しない。 */
export function buildDuplicateTask(
  original: Task,
  newId: Id,
  suffix: string,
  sortOrder: number,
  timestamp: string,
): Task {
  return {
    ...original,
    id: newId,
    title: `${original.title}${suffix}`,
    tagIds: [...original.tagIds],
    sortOrder,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

// ---------- 添付ファイルの上限判定 ----------

/** 添付ファイルの上限。スナップショット肥大化防止のため。 */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 1ファイル 5MB
export const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 合計 20MB

export type AttachmentError = 'tooLarge' | 'totalTooLarge' | 'taskNotFound';

/** 添付可否を判定する。問題なければ null。 */
export function checkAttachmentLimits(
  attachments: Attachment[],
  size: number,
): AttachmentError | null {
  if (size > MAX_ATTACHMENT_BYTES) return 'tooLarge';
  const total = attachments.reduce((sum, a) => sum + a.size, 0);
  if (total + size > MAX_TOTAL_ATTACHMENT_BYTES) return 'totalTooLarge';
  return null;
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

