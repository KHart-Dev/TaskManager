// データモデル（docs/DATABASE.md に対応）
// 全ビューがこの単一データを共有する。ビューごとの個別データ保持は禁止。

export type Id = string;
export const UNCLASSIFIED_PROJECT_ID = 'lattice:unclassified';

export interface ProjectNote {
  id: Id;
  text: string;
  createdAt: string;
  /** 情報・アイデアハブのドキュメントを貼った場合の参照（内容は常に最新を表示） */
  documentId?: Id;
}

export interface Project {
  id: Id;
  name: string;
  description: string;
  /** 付箋メモ（リンク付き可）。旧データ互換のため任意 */
  notes?: ProjectNote[];
  color: string;
  favorite: boolean;
  sortOrder: number;
  createdAt: string;
}

export type Priority = 'low' | 'medium' | 'high' | 'urgent';

export interface Task {
  id: Id;
  projectId: Id;
  parentId: Id | null;
  title: string;
  description: string;
  statusId: Id;
  priority: Priority;
  startDate: string | null; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  progress: number; // 0-100
  estimateHours: number | null;
  tagIds: Id[];
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskStatus {
  id: Id;
  projectId: Id;
  name: string;
  color: string;
  sortOrder: number;
  isDone: boolean;
}

export interface TaskDependency {
  id: Id;
  predecessorId: Id; // 先行タスク
  successorId: Id; // 後続タスク
}

export interface Tag {
  id: Id;
  /** 所属プロジェクト。タグはプロジェクトごとに分ける。旧データの未使用タグは null（未割り当て） */
  projectId?: Id | null;
  name: string;
  color: string;
}

export interface Milestone {
  id: Id;
  projectId: Id;
  name: string;
  date: string; // YYYY-MM-DD
}

export interface Reminder {
  id: Id;
  taskId: Id;
  remindAt: string; // ISO datetime
  status: 'scheduled' | 'notified' | 'acknowledged';
  acknowledgedAt: string | null;
  snoozeCount: number;
  missedWhileClosed: boolean;
}

export interface DocumentFolder {
  id: Id;
  name: string;
  sortOrder: number;
}

export type DocumentFormat = 'markdown' | 'html';

export interface AppDocument {
  id: Id;
  folderId: Id | null;
  title: string;
  format: DocumentFormat;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocTaskLink {
  id: Id;
  documentId: Id;
  taskId: Id;
}

/**
 * タスク添付ファイル。Web版・Windows版共通でスナップショット内に
 * base64 データとして保持する（JSONバックアップにも含まれる）。
 * 将来課題: Windows版でファイル実体をアプリデータフォルダへ別保管し、
 * スナップショットにはメタデータのみ持つ方式への移行。
 */
export interface Attachment {
  id: Id;
  taskId: Id;
  fileName: string;
  mimeType: string;
  size: number; // バイト数（元のファイルサイズ）
  dataBase64: string;
  createdAt: string;
}

/** 保存済みビュー。スコープ・表示ビュー・フィルター・ソートを名前付きで保持する。 */
export interface SavedView {
  id: Id;
  name: string;
  scopeKind: 'home' | 'myTasks' | 'inbox' | 'favorites' | 'project' | 'all';
  projectId: Id | null;
  view: string; // ViewKey（uiState.ts）。循環参照回避のため文字列で保持
  filterStatusId: Id | null;
  filterPriority: Priority | null;
  filterTagId: Id | null;
  dueFrom: string | null; // YYYY-MM-DD
  dueTo: string | null;
  sortKey: 'sortOrder' | 'dueDate' | 'priority' | 'title' | 'progress';
  sortOrder: number;
  createdAt: string;
}

export interface AIProviderSettings {
  provider: string | null; // 未接続。資格情報管理は未実装。
}

export type Theme = 'light' | 'dark';
export type Language = 'ja' | 'en';

export interface UserSettings {
  theme: Theme;
  language: Language;
  /** 依存関係に基づく日程の自動再スケジュール。未設定（旧データ）はオン扱い。 */
  autoReschedule?: boolean;
  /** Vault から取り込んだスナップショットは端末内に保持する。 */
  vaultLocalOnly?: boolean;
  vaultTaskReceipts?: string[];
}

export interface AppData {
  version: 2;
  projects: Project[];
  tasks: Task[];
  statuses: TaskStatus[];
  dependencies: TaskDependency[];
  tags: Tag[];
  milestones: Milestone[];
  reminders: Reminder[];
  folders: DocumentFolder[];
  documents: AppDocument[];
  docTaskLinks: DocTaskLink[];
  savedViews: SavedView[];
  attachments: Attachment[];
  settings: UserSettings;
}

export function emptyData(): AppData {
  return {
    version: 2,
    projects: [],
    tasks: [],
    statuses: [],
    dependencies: [],
    tags: [],
    milestones: [],
    reminders: [],
    folders: [],
    documents: [],
    docTaskLinks: [],
    savedViews: [],
    attachments: [],
    settings: { theme: 'light', language: 'ja' },
  };
}
