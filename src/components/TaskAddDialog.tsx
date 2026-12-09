import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, Id, Priority } from '../types';
import { t } from '../i18n';
import { createTask } from '../data/store';
import { projectStatuses } from '../data/selectors';

interface Props {
  data: AppData;
  initialProjectId: Id | null;
  initialStatusId: Id | null;
  onClose: () => void;
  onCreated: (taskId: Id, projectId: Id) => void;
}

const PRIORITIES: Array<{ key: Priority; labelKey: 'priorityLow' | 'priorityMedium' | 'priorityHigh' | 'priorityUrgent' }> = [
  { key: 'low', labelKey: 'priorityLow' },
  { key: 'medium', labelKey: 'priorityMedium' },
  { key: 'high', labelKey: 'priorityHigh' },
  { key: 'urgent', labelKey: 'priorityUrgent' },
];

/** タスク追加ウィンドウ。ショートカット（n / Ctrl+K）とステータス列の追加ボタンから開く。 */
export default function TaskAddDialog({ data, initialProjectId, initialStatusId, onClose, onCreated }: Props) {
  const lang = data.settings.language;
  const ja = lang === 'ja';
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<Id | null>(
    initialProjectId ?? data.projects[0]?.id ?? null,
  );
  const [statusId, setStatusId] = useState<Id | null>(initialStatusId);
  const [priority, setPriority] = useState<Priority>('medium');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const statuses = useMemo(
    () => (projectId ? projectStatuses(data, projectId) : []),
    [data, projectId],
  );
  const effectiveStatusId =
    statusId && statuses.some((s) => s.id === statusId) ? statusId : statuses[0]?.id ?? null;

  const submit = () => {
    const trimmed = title.trim();
    if (!trimmed || !projectId || !effectiveStatusId) return;
    const id = createTask({
      projectId,
      parentId: null,
      title: trimmed,
      statusId: effectiveStatusId,
      priority,
      startDate: startDate || null,
      dueDate: dueDate || null,
    });
    onCreated(id, projectId);
    onClose();
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog task-add-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t(lang, 'addTask')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <h3>{t(lang, 'addTask')}</h3>
        <input
          ref={inputRef}
          className="task-add-title"
          placeholder={ja ? 'タスク名' : 'Task title'}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="task-add-fields">
          <label>
            <span>{ja ? 'プロジェクト' : 'Project'}</span>
            <select
              value={projectId ?? ''}
              onChange={(e) => { setProjectId(e.target.value); setStatusId(null); }}
            >
              {data.projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{ja ? 'ステータス' : 'Status'}</span>
            <select
              value={effectiveStatusId ?? ''}
              onChange={(e) => setStatusId(e.target.value)}
            >
              {statuses.map((status) => (
                <option key={status.id} value={status.id}>{status.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{t(lang, 'priority')}</span>
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p.key} value={p.key}>{t(lang, p.labelKey)}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="task-add-fields task-add-dates">
          <label>
            <span>{ja ? '開始日' : 'Start date'}</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>
            <span>{ja ? '終了日（期限）' : 'Due date'}</span>
            <input type="date" value={dueDate} min={startDate || undefined} onChange={(e) => setDueDate(e.target.value)} />
          </label>
          <div className="task-add-date-presets">
            <button type="button" onClick={() => { const d = new Date().toLocaleDateString('en-CA'); setStartDate(d); setDueDate(d); }}>
              {ja ? '今日' : 'Today'}
            </button>
            <button type="button" onClick={() => {
              const start = new Date();
              const due = new Date(start.getTime() + 6 * 86400000);
              setStartDate(start.toLocaleDateString('en-CA'));
              setDueDate(due.toLocaleDateString('en-CA'));
            }}>
              {ja ? '今週' : 'This week'}
            </button>
            <button type="button" onClick={() => { setStartDate(''); setDueDate(''); }}>
              {ja ? 'クリア' : 'Clear'}
            </button>
          </div>
        </div>
        {startDate && dueDate && dueDate < startDate && (
          <p className="error-box" role="alert">{ja ? '終了日が開始日より前になっています' : 'Due date is before start date'}</p>
        )}
        <div className="task-add-actions">
          <span className="muted small">{ja ? 'Enterで追加 ・ Escで閉じる' : 'Enter to add · Esc to close'}</span>
          <button onClick={onClose}>{t(lang, 'cancel')}</button>
          <button className="btn-primary" onClick={submit} disabled={!title.trim() || !projectId || (!!startDate && !!dueDate && dueDate < startDate)}>
            {t(lang, 'addTask')}
          </button>
        </div>
      </div>
    </div>
  );
}
