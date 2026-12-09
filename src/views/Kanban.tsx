import { useMemo, useRef, useState, type DragEvent } from 'react';
import type { AppData, Id, Task } from '../types';
import { t, tf } from '../i18n';
import {
  createStatus,
  createTask,
  deleteStatus,
  moveTask,
  updateStatus,
} from '../data/store';
import { PRIORITY_COLORS, projectStatuses } from '../data/selectors';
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

export default function Kanban({ data, projectId, tasks, onSelectTask }: Props) {
  const lang = data.settings.language;
  const dragTaskId = useRef<Id | null>(null);
  const [dropTarget, setDropTarget] = useState<{ statusId: Id; beforeId: Id | null } | null>(null);
  const [newTitles, setNewTitles] = useState<Record<Id, string>>({});
  const [showStatusManager, setShowStatusManager] = useState(false);
  const [newStatusName, setNewStatusName] = useState('');
  const contextMenu = useTaskContextMenu(data, onSelectTask);
  const childrenByParent = useMemo(() => {
    const groups = new Map<Id, Task[]>();
    for (const task of data.tasks) {
      if (task.projectId !== projectId || !task.parentId) continue;
      const siblings = groups.get(task.parentId) ?? [];
      siblings.push(task);
      groups.set(task.parentId, siblings);
    }
    for (const siblings of groups.values()) siblings.sort((a, b) => a.sortOrder - b.sortOrder);
    return groups;
  }, [data.tasks, projectId]);

  if (!projectId) {
    return <div className="view muted">{t(lang, 'selectProject')}</div>;
  }
  const statuses = projectStatuses(data, projectId);
  const doneStatus = statuses.find((status) => status.isDone);
  const openStatus = statuses.find((status) => !status.isDone);
  const doneIds = new Set(statuses.filter((status) => status.isDone).map((status) => status.id));

  const finishDrag = () => {
    dragTaskId.current = null;
    setDropTarget(null);
  };

  const allowDrop = (event: DragEvent, statusId: Id, beforeId: Id | null) => {
    if (!dragTaskId.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget((previous) => previous?.statusId === statusId && previous.beforeId === beforeId
      ? previous : { statusId, beforeId });
  };

  const handleDrop = (event: DragEvent, statusId: Id, beforeId: Id | null) => {
    const id = dragTaskId.current;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    finishDrag();
    if (tasks.some((task) => task.id === id && task.projectId === projectId)) moveTask(id, statusId, beforeId);
  };

  return (
    <div className="view">
      <div className="view-actions">
        <button onClick={() => setShowStatusManager((v) => !v)}>
          {t(lang, 'manageStatuses')}
        </button>
      </div>
      {showStatusManager && (
        <div className="panel status-manager">
          {statuses.map((s) => (
            <div key={s.id} className="inline-row">
              <input
                value={s.name}
                onChange={(e) => updateStatus(s.id, { name: e.target.value })}
              />
              <input
                type="color"
                value={s.color}
                onChange={(e) => updateStatus(s.id, { color: e.target.value })}
              />
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={s.isDone}
                  onChange={(e) => updateStatus(s.id, { isDone: e.target.checked })}
                />
                {t(lang, 'done')}
              </label>
              <button
                className="icon-btn danger"
                title={t(lang, 'delete')}
                onClick={() => {
                  if (!deleteStatus(s.id)) {
                    window.alert(t(lang, 'lastStatusCannotDelete'));
                  }
                }}
              >
                ✕
              </button>
            </div>
          ))}
          <div className="inline-form">
            <input
              value={newStatusName}
              placeholder={t(lang, 'addStatus')}
              onChange={(e) => setNewStatusName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newStatusName.trim()) {
                  createStatus(projectId, newStatusName.trim(), '#6b7280');
                  setNewStatusName('');
                }
              }}
            />
            <button
              onClick={() => {
                if (newStatusName.trim()) {
                  createStatus(projectId, newStatusName.trim(), '#6b7280');
                  setNewStatusName('');
                }
              }}
            >
              {t(lang, 'addStatus')}
            </button>
          </div>
        </div>
      )}

      <div className="kanban">
        {statuses.map((status) => {
          const columnTasks = tasks
            .filter((x) => x.statusId === status.id)
            .sort((a, b) => a.sortOrder - b.sortOrder);
          return (
            <section
              key={status.id}
              className={dropTarget?.statusId === status.id ? 'kanban-column drop-column' : 'kanban-column'}
              onDragOver={(e) => allowDrop(e, status.id, null)}
              onDrop={(e) => handleDrop(e, status.id, null)}
            >
              <header className="kanban-column-header">
                <span className="color-dot" style={{ background: status.color }} />
                {status.name}
                <span className="muted"> ({columnTasks.length})</span>
                {status.isDone && <span className="done-label">{t(lang, 'done')}</span>}
                {columnTasks.length > 0 && (
                  <span className="column-progress" title={`${Math.round(columnTasks.reduce((sum, x) => sum + x.progress, 0) / columnTasks.length)}%`}>
                    <i style={{ width: `${columnTasks.reduce((sum, x) => sum + x.progress, 0) / columnTasks.length}%` }} />
                  </span>
                )}
              </header>
              <div className="kanban-cards">
                {columnTasks.map((task) => {
                  const children = childrenByParent.get(task.id) ?? [];
                  const childCount = children.length;
                  const taskTags = data.tags.filter((tag) => task.tagIds.includes(tag.id));
                  return (
                    <article
                      key={task.id}
                      className={
                        dropTarget?.beforeId === task.id ? 'kanban-card drop-before' : 'kanban-card'
                      }
                      draggable
                      onDragStart={(e) => {
                        dragTaskId.current = task.id;
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', task.id);
                      }}
                      onDragEnd={finishDrag}
                      onDragOver={(e) => allowDrop(e, status.id, task.id)}
                      onDrop={(e) => handleDrop(e, status.id, task.id)}
                      onClick={() => onSelectTask(task.id)}
                      onContextMenu={(e) => contextMenu.open(e, task)}
                    >
                      <div className="kanban-card-title">{task.title}</div>
                      <div className="kanban-card-meta">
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
                          const info = dueInfo(task.dueDate, lang, doneIds.has(task.statusId));
                          return (
                            <span className={info.overdue ? 'due overdue' : info.today ? 'due today' : 'muted'}>
                              {info.overdue ? '⚠ ' : ''}{info.relative}（{task.dueDate}）
                            </span>
                          );
                        })()}
                        {childCount > 0 && <span className="muted">{tf(lang, 'childCount', { count: childCount })}</span>}
                        {task.progress > 0 && <span className="muted">{task.progress}%</span>}
                        {taskTags.map((tag) => (
                          <span key={tag.id} className="tag-chip" style={{ borderColor: tag.color, background: `color-mix(in srgb, ${tag.color} 16%, transparent)` }}>
                            <span className="tag-dot" style={{ background: tag.color }} />
                            {tag.name}
                          </span>
                        ))}
                      </div>
                      {childCount > 0 && (
                        <ul className="kanban-checklist" onClick={(event) => event.stopPropagation()}>
                          {children.map((child) => {
                            const checked = doneIds.has(child.statusId);
                            const next = checked ? openStatus : doneStatus;
                            return (
                              <li key={child.id}>
                                <label className="checkbox-label" title={next ? undefined : t(lang, 'checklistNeedsStatus')}>
                                  <input type="checkbox" checked={checked} disabled={!next}
                                    onChange={() => { if (next) moveTask(child.id, next.id, null); }} />
                                  <span>{child.title}</span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </article>
                  );
                })}
              </div>
              <div className="inline-form">
                <input
                  value={newTitles[status.id] ?? ''}
                  placeholder={t(lang, 'addTask')}
                  onChange={(e) =>
                    setNewTitles({ ...newTitles, [status.id]: e.target.value })
                  }
                  onKeyDown={(e) => {
                    const title = (newTitles[status.id] ?? '').trim();
                    if (e.key === 'Enter' && title) {
                      createTask({ projectId, parentId: null, title, statusId: status.id });
                      setNewTitles({ ...newTitles, [status.id]: '' });
                    }
                  }}
                />
              </div>
            </section>
          );
        })}
      </div>
      {contextMenu.element}
    </div>
  );
}
