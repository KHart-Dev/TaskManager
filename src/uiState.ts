import type { Id } from './types';

export type ViewKey =
  | 'dashboard'
  | 'kanban'
  | 'tree'
  | 'table'
  | 'gantt'
  | 'calendar'
  | 'docs'
  | 'settings'
  | 'search';

export type Scope =
  | { kind: 'home' }
  | { kind: 'myTasks' }
  | { kind: 'inbox' }
  | { kind: 'favorites' }
  | { kind: 'project'; projectId: Id }
  | { kind: 'all' };

export interface UiState {
  scope: Scope;
  view: ViewKey;
  selectedTaskId: Id | null;
  selectedDocumentId: Id | null;
  searchQuery: string;
  filterStatusId: Id | null;
  filterPriority: string | null;
  filterTagId: Id | null;
  dueFrom: string | null;
  dueTo: string | null;
  sortKey: 'sortOrder' | 'dueDate' | 'priority' | 'title' | 'progress';
}
