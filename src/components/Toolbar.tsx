import { useMemo, useState } from 'react';
import type { AppData } from '../types';
import type { UiState, ViewKey } from '../uiState';
import { localeOf, t } from '../i18n';
import { createTask } from '../data/store';
import ReminderActions from './ReminderActions';
import Icon, { type IconName } from './Icon';
import { projectName, projectStatuses } from '../data/selectors';

interface Props {
  data: AppData;
  ui: UiState;
  setUi: (patch: Partial<UiState>) => void;
  showNotifications: boolean;
  onToggleNotifications: () => void;
  onOpenReminder: (taskId: string) => void;
  notificationFailure: boolean;
  onToggleSidebar: () => void;
}

const VIEW_TABS: Array<{ key: ViewKey; labelKey: 'dashboard' | 'kanban' | 'tree' | 'table' | 'gantt' | 'calendar'; icon: IconName }> = [
  { key: 'dashboard', labelKey: 'dashboard', icon: 'dashboard' },
  { key: 'kanban', labelKey: 'kanban', icon: 'view_column' },
  { key: 'tree', labelKey: 'tree', icon: 'account_tree' },
  { key: 'table', labelKey: 'table', icon: 'table_chart' },
  { key: 'gantt', labelKey: 'gantt', icon: 'timeline' },
  { key: 'calendar', labelKey: 'calendar', icon: 'calendar_month' },
];

export default function Toolbar({ data, ui, setUi, showNotifications, onToggleNotifications,
  onOpenReminder, notificationFailure, onToggleSidebar }: Props) {
  const lang = data.settings.language;
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const activeFilterCount = [ui.filterStatusId, ui.filterPriority, ui.filterTagId, ui.dueFrom, ui.dueTo]
    .filter(Boolean).length;

  const currentProjectId =
    ui.scope.kind === 'project' ? ui.scope.projectId : data.projects[0]?.id;

  const scopeLabel = useMemo(() => {
    switch (ui.scope.kind) {
      case 'project':
        return projectName(data, ui.scope.projectId);
      case 'myTasks':
        return t(lang, 'myTasks');
      case 'inbox':
        return t(lang, 'inbox');
      case 'favorites':
        return t(lang, 'favorites');
      case 'all':
        return t(lang, 'allProjects');
      default:
        return t(lang, 'home');
    }
  }, [data, ui.scope, lang]);

  const dueReminders = data.reminders.filter((r) => r.status === 'notified')
    .sort((left, right) => Date.parse(left.remindAt) - Date.parse(right.remindAt));

  const addTask = () => {
    const title = newTaskTitle.trim();
    if (!title || !currentProjectId) return;
    const id = createTask({ projectId: currentProjectId, parentId: null, title });
    setNewTaskTitle('');
    setUi({ selectedTaskId: id });
  };

  const statuses =
    ui.scope.kind === 'project'
      ? projectStatuses(data, ui.scope.projectId)
      : [];

  return (
    <header className="toolbar">
      <div className="toolbar-row">
        <button className="sidebar-menu-btn" onClick={onToggleSidebar} aria-label="メニュー">
          <Icon name="menu" />
        </button>
        <span className="breadcrumb">{scopeLabel}</span>
        <div className="view-tabs">
          {VIEW_TABS.map((tab) => (
            <button
              key={tab.key}
              className={ui.view === tab.key ? 'tab active' : 'tab'}
              onClick={() => setUi({ view: tab.key })}
            >
              <Icon name={tab.icon} />
              {t(lang, tab.labelKey)}
            </button>
          ))}
        </div>
        <div className="toolbar-spacer" />
        <span className="search-wrap">
          <Icon name="search" size={16} />
          <input
          id="global-search-input"
          className="search-input"
          placeholder={t(lang, 'search')}
          value={ui.searchQuery}
          onChange={(e) =>
            setUi({ searchQuery: e.target.value, view: e.target.value ? 'search' : ui.view })
          }
          />
          <kbd className="search-kbd" aria-hidden="true">/</kbd>
        </span>
        <div className="notification-wrap">
          <button className="btn-with-icon" aria-expanded={showNotifications} onClick={onToggleNotifications}>
            <Icon name="notifications" />
            {t(lang, 'notifications')}
            {dueReminders.length > 0 ? ` (${dueReminders.length})` : ''}
          </button>
          {showNotifications && (
            <div className="notification-panel">
              {dueReminders.length === 0 && <div>{t(lang, 'noNotifications')}</div>}
              {dueReminders.map((r) => {
                const task = data.tasks.find((x) => x.id === r.taskId);
                return (
                  <div key={r.id} className="notification-item">
                    <button className="link-btn" onClick={() => onOpenReminder(r.taskId)}>
                      {task?.title ?? t(lang, 'deletedTask')}
                    </button>
                    <span className="muted">
                      {r.missedWhileClosed && `${t(lang, 'overdueWhileAway')} `}
                      {new Date(r.remindAt).toLocaleString(localeOf(lang))}
                    </span>
                    <ReminderActions id={r.id} lang={lang} />
                  </div>
                );
              })}
              {notificationFailure && <div role="alert" className="error-box">{t(lang, 'notificationFailed')}</div>}
            </div>
          )}
        </div>
      </div>
      <div className="toolbar-row">
        <input
          id="task-add-input"
          placeholder={t(lang, 'addTask')}
          value={newTaskTitle}
          onChange={(e) => setNewTaskTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addTask();
          }}
          disabled={!currentProjectId}
        />
        <button className="btn-with-icon btn-primary" onClick={addTask} disabled={!currentProjectId}>
          <Icon name="add_task" />
          {t(lang, 'addTask')}
        </button>
        <div className="toolbar-spacer" />
        <button
          className={showFilters || activeFilterCount > 0 ? 'btn-with-icon filter-toggle active' : 'btn-with-icon filter-toggle'}
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
        >
          <Icon name="filter_list" />
          {lang === 'ja' ? 'フィルター' : 'Filters'}
          {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </button>
      </div>
      {showFilters && (
      <div className="toolbar-row toolbar-filters">
        {statuses.length > 0 && (
          <select
            value={ui.filterStatusId ?? ''}
            onChange={(e) => setUi({ filterStatusId: e.target.value || null })}
            title={t(lang, 'filterStatus')}
          >
            <option value="">{t(lang, 'filterStatus')}: {t(lang, 'allProjects')}</option>
            {statuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <select
          value={ui.filterPriority ?? ''}
          onChange={(e) => setUi({ filterPriority: e.target.value || null })}
          title={t(lang, 'priority')}
        >
          <option value="">{t(lang, 'priority')}: {t(lang, 'all')}</option>
          <option value="urgent">{t(lang, 'priorityUrgent')}</option>
          <option value="high">{t(lang, 'priorityHigh')}</option>
          <option value="medium">{t(lang, 'priorityMedium')}</option>
          <option value="low">{t(lang, 'priorityLow')}</option>
        </select>
        {data.tags.length > 0 && (
          <select
            value={ui.filterTagId ?? ''}
            onChange={(e) => setUi({ filterTagId: e.target.value || null })}
            title={t(lang, 'filterTag')}
          >
            <option value="">{t(lang, 'filterTag')}: {t(lang, 'allProjects')}</option>
            {data.tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        )}
        <label className="muted small">
          {t(lang, 'dueFrom')}
          <input
            type="date"
            value={ui.dueFrom ?? ''}
            onChange={(e) => setUi({ dueFrom: e.target.value || null })}
          />
        </label>
        <label className="muted small">
          {t(lang, 'dueTo')}
          <input
            type="date"
            value={ui.dueTo ?? ''}
            onChange={(e) => setUi({ dueTo: e.target.value || null })}
          />
        </label>
        <Icon name="sort" />
        <select
          value={ui.sortKey}
          onChange={(e) => setUi({ sortKey: e.target.value as UiState['sortKey'] })}
          title={t(lang, 'sortBy')}
        >
          <option value="sortOrder">{t(lang, 'sortBy')}: {t(lang, 'manualOrder')}</option>
          <option value="dueDate">{t(lang, 'sortBy')}: {t(lang, 'dueDate')}</option>
          <option value="priority">{t(lang, 'sortBy')}: {t(lang, 'priority')}</option>
          <option value="title">{t(lang, 'sortBy')}: {t(lang, 'title')}</option>
          <option value="progress">{t(lang, 'sortBy')}: {t(lang, 'progress')}</option>
        </select>
        {activeFilterCount > 0 && (
          <button
            className="link-btn"
            onClick={() => setUi({ filterStatusId: null, filterPriority: null, filterTagId: null, dueFrom: null, dueTo: null })}
          >
            {lang === 'ja' ? 'フィルターをクリア' : 'Clear filters'}
          </button>
        )}
      </div>
      )}
    </header>
  );
}
