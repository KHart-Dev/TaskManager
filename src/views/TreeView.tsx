import { useState } from 'react';
import Icon from '../components/Icon';
import type { AppData, Id, Task } from '../types';
import { t } from '../i18n';
import { createTask } from '../data/store';
import { PRIORITY_COLORS, statusName } from '../data/selectors';
import { useTaskContextMenu } from '../components/TaskContextMenu';
import { dueInfo } from '../due';

interface Props {
  data: AppData;
  projectId: Id | null;
  tasks: Task[];
  onSelectTask: (id: Id | null) => void;
}

const PRIORITY_LABEL_KEY = {
  low: 'priorityLow',
  medium: 'priorityMedium',
  high: 'priorityHigh',
  urgent: 'priorityUrgent',
} as const;

export default function TreeView({ data, projectId, tasks, onSelectTask }: Props) {
  const lang = data.settings.language;
  const [collapsed, setCollapsed] = useState<Set<Id>>(new Set());
  const [addingTo, setAddingTo] = useState<Id | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const contextMenu = useTaskContextMenu(data, onSelectTask);

  if (!projectId) {
    return <div className="view muted">{t(lang, 'selectProject')}</div>;
  }

  const taskIds = new Set(tasks.map((x) => x.id));
  const roots = tasks
    .filter((x) => x.parentId === null || !taskIds.has(x.parentId))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const toggle = (id: Id) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
  };

  let rowIndex = 0;
  const renderTask = (task: Task, depth: number): React.ReactNode => {
    const delay = Math.min(rowIndex++, 14) * 35;
    const children = data.tasks
      .filter((x) => x.parentId === task.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const isCollapsed = collapsed.has(task.id);
    return (
      <div key={task.id}>
        <div
          className="tree-row"
          style={{ paddingLeft: depth * 20, animationDelay: `${delay}ms` }}
          onContextMenu={(e) => contextMenu.open(e, task)}
        >
          {children.length > 0 ? (
            <button className="icon-btn" onClick={() => toggle(task.id)}>
              {isCollapsed ? '▶' : '▼'}
            </button>
          ) : (
            <span className="tree-spacer" />
          )}
          <button className="link-btn" onClick={() => onSelectTask(task.id)}>
            {task.title}
          </button>
          <span className="muted small">[{statusName(data, task.statusId)}]</span>
          <span
            className="priority-badge"
            style={{
              borderColor: PRIORITY_COLORS[task.priority],
              color: PRIORITY_COLORS[task.priority],
            }}
          >
            {t(lang, PRIORITY_LABEL_KEY[task.priority])}
          </span>
          {task.dueDate && (() => {
            const info = dueInfo(task.dueDate, lang);
            return (
              <span className={info.overdue ? 'due overdue small' : info.today ? 'due today small' : 'muted small'}>
                {info.overdue ? '⚠ ' : ''}{info.relative}（{task.dueDate}）
              </span>
            );
          })()}
          <span className="muted small">{task.progress}%</span>
          <button
            className="icon-btn"
            title={t(lang, 'addSubtask')}
            onClick={() => {
              setAddingTo(task.id);
              setNewTitle('');
            }}
          >
            ＋
          </button>
        </div>
        {addingTo === task.id && (
          <div className="inline-form" style={{ paddingLeft: (depth + 1) * 20 + 24 }}>
            <input
              autoFocus
              value={newTitle}
              placeholder={t(lang, 'subtaskName')}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newTitle.trim()) {
                  createTask({
                    projectId,
                    parentId: task.id,
                    title: newTitle.trim(),
                    statusId: task.statusId,
                  });
                  setAddingTo(null);
                  if (collapsed.has(task.id)) toggle(task.id);
                }
                if (e.key === 'Escape') setAddingTo(null);
              }}
            />
            <button onClick={() => setAddingTo(null)}>{t(lang, 'cancel')}</button>
          </div>
        )}
        {!isCollapsed && children.map((child) => renderTask(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="view">
      {roots.length === 0 && (
        <div className="empty-state">
          <Icon name="account_tree" size={48} />
          <span>{t(lang, 'noTasks')}</span>
          <button
            className="btn-primary"
            onClick={() => document.getElementById('task-add-input')?.focus()}
          >
            {t(lang, 'addTask')}
          </button>
        </div>
      )}
      {roots.map((task) => renderTask(task, 0))}
      {contextMenu.element}
    </div>
  );
}
