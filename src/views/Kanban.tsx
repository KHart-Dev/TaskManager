import { useState } from 'react';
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
  const [dragTaskId, setDragTaskId] = useState<Id | null>(null);
  const [dropTarget, setDropTarget] = useState<{ statusId: Id; beforeId: Id | null } | null>(null);
  const [newTitles, setNewTitles] = useState<Record<Id, string>>({});
  const [showStatusManager, setShowStatusManager] = useState(false);
  const [newStatusName, setNewStatusName] = useState('');
  const contextMenu = useTaskContextMenu(data, onSelectTask);

  if (!projectId) {
    return <div className="view muted">{t(lang, 'selectProject')}</div>;
  }
  const statuses = projectStatuses(data, projectId);

  const handleDrop = (statusId: Id, beforeId: Id | null) => {
    if (dragTaskId) moveTask(dragTaskId, statusId, beforeId);
    setDragTaskId(null);
    setDropTarget(null);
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
              className="kanban-column"
              onDragOver={(e) => {
                e.preventDefault();
                setDropTarget({ statusId: status.id, beforeId: null });
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDrop(status.id, dropTarget?.beforeId ?? null);
              }}
            >
              <header className="kanban-column-header">
                <span className="color-dot" style={{ background: status.color }} />
                {status.name}
                <span className="muted"> ({columnTasks.length})</span>
                {status.isDone && <span className="done-label">{t(lang, 'done')}</span>}
              </header>
              <div className="kanban-cards">
                {columnTasks.map((task) => {
                  const childCount = data.tasks.filter((x) => x.parentId === task.id).length;
                  const taskTags = data.tags.filter((tag) => task.tagIds.includes(tag.id));
                  return (
                    <article
                      key={task.id}
                      className={
                        dropTarget?.beforeId === task.id ? 'kanban-card drop-before' : 'kanban-card'
                      }
                      draggable
                      onDragStart={(e) => {
                        setDragTaskId(task.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', task.id);
                      }}
                      onDragEnd={() => {
                        setDragTaskId(null);
                        setDropTarget(null);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDropTarget({ statusId: status.id, beforeId: task.id });
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDrop(status.id, task.id);
                      }}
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
                        {task.dueDate && <span className="muted">{task.dueDate}</span>}
                        {childCount > 0 && <span className="muted">{tf(lang, 'childCount', { count: childCount })}</span>}
                        {task.progress > 0 && <span className="muted">{task.progress}%</span>}
                      </div>
                      {taskTags.length > 0 && (
                        <div className="tag-list">
                          {taskTags.map((tag) => (
                            <span key={tag.id} className="tag-chip" style={{ borderColor: tag.color }}>
                              {tag.name}
                            </span>
                          ))}
                        </div>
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
