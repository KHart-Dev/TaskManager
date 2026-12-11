import { useMemo, useRef, useState } from 'react';
import ReminderActions from './ReminderActions';
import Icon from './Icon';
import type { AppData, Attachment, Id, Priority } from '../types';
import { localeOf, t, tf } from '../i18n';
import {
  addAttachment,
  addDependency,
  createReminder,
  createSubtasksBulk,
  createTag,
  createTask,
  decomposeLocally,
  deleteAttachment,
  deleteDependency,
  deleteReminder,
  deleteTask,
  linkDocTask,
  selfAndDescendantIds,
  unlinkDocTask,
  updateTask,
  type DecompositionItem,
} from '../data/store';
import { PRIORITY_COLORS, projectStatuses } from '../data/selectors';

interface Props {
  data: AppData;
  taskId: Id;
  onClose: () => void;
  onSelectTask: (id: Id | null) => void;
  onOpenDoc: () => void;
}

const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** ダウンロード用ファイル名のサニタイズ（パス区切り・制御文字・先頭ドットを除去）。 */
function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '');
  return cleaned || 'attachment';
}

function downloadAttachment(attachment: Attachment) {
  const binary = atob(attachment.dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: attachment.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFileName(attachment.fileName);
  a.click();
  URL.revokeObjectURL(url);
}
const PRIORITY_LABEL_KEY = {
  low: 'priorityLow',
  medium: 'priorityMedium',
  high: 'priorityHigh',
  urgent: 'priorityUrgent',
} as const;

export default function DetailPanel({ data, taskId, onClose, onSelectTask, onOpenDoc }: Props) {
  const lang = data.settings.language;
  const task = data.tasks.find((x) => x.id === taskId);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [tagName, setTagName] = useState('');
  const [reminderAt, setReminderAt] = useState('');
  const [predecessorId, setPredecessorId] = useState('');
  const [linkDocId, setLinkDocId] = useState('');
  const [error, setError] = useState('');
  const [decomposeText, setDecomposeText] = useState('');
  const [decomposePreview, setDecomposePreview] = useState<DecompositionItem[] | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const forbiddenParents = useMemo(
    () => (task ? selfAndDescendantIds(data.tasks, task.id) : new Set<Id>()),
    [data.tasks, task],
  );

  if (!task) {
    return (
      <aside className="detail-panel">
        <button onClick={onClose}>{t(lang, 'close')}</button>
        <p className="muted">{t(lang, 'taskNotFound')}</p>
      </aside>
    );
  }

  const statuses = projectStatuses(data, task.projectId);
  const subtasks = data.tasks
    .filter((x) => x.parentId === task.id)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const parentCandidates = data.tasks.filter(
    (x) => x.projectId === task.projectId && !forbiddenParents.has(x.id),
  );
  const taskTags = data.tags.filter((tag) => task.tagIds.includes(tag.id));
  const predecessors = data.dependencies.filter((d) => d.successorId === task.id);
  const successors = data.dependencies.filter((d) => d.predecessorId === task.id);
  const reminders = data.reminders.filter((r) => r.taskId === task.id);
  const links = data.docTaskLinks.filter((l) => l.taskId === task.id);
  const attachments = data.attachments
    .filter((a) => a.taskId === task.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const attachFiles = async (files: FileList) => {
    setAttachmentError('');
    for (const file of Array.from(files)) {
      try {
        const buffer = await file.arrayBuffer();
        let binary = '';
        const bytes = new Uint8Array(buffer);
        const CHUNK = 0x8000;
        for (let i = 0; i < bytes.length; i += CHUNK) {
          binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
        }
        const result = addAttachment(task.id, {
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          dataBase64: btoa(binary),
        });
        if (result === 'tooLarge') {
          setAttachmentError(tf(lang, 'attachmentTooLarge', { name: file.name }));
        } else if (result === 'totalTooLarge') {
          setAttachmentError(tf(lang, 'attachmentTotalTooLarge', { name: file.name }));
        }
      } catch {
        setAttachmentError(tf(lang, 'attachmentReadFailed', { name: file.name }));
      }
    }
  };

  const taskTitle = (id: Id) => data.tasks.find((x) => x.id === id)?.title ?? t(lang, 'deletedItem');

  return (
    <aside className="detail-panel">
      <div className="detail-header">
        <strong>{t(lang, 'taskDetail')}</strong>
        <button className="icon-btn" aria-label={t(lang, 'close')} onClick={onClose}><Icon name="close" /></button>
      </div>
      {error && <div className="error-box">{error}</div>}

      <label className="detail-title-label">
        <input
          className="detail-title"
          aria-label={t(lang, 'title')}
          value={task.title}
          onChange={(e) => updateTask(task.id, { title: e.target.value })}
        />
      </label>
      <label className="detail-description-label">
        <textarea
          className="detail-description"
          aria-label={t(lang, 'description')}
          placeholder={lang === 'ja' ? '説明を追加…' : 'Add a description…'}
          rows={4}
          value={task.description}
          onChange={(e) => updateTask(task.id, { description: e.target.value })}
        />
      </label>
      <div className="form-row">
        <label>
          {t(lang, 'status')}
          <select
            value={task.statusId}
            onChange={(e) => updateTask(task.id, { statusId: e.target.value })}
          >
            {statuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(lang, 'priority')}
          <select
            value={task.priority}
            onChange={(e) => updateTask(task.id, { priority: e.target.value as Priority })}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(lang, PRIORITY_LABEL_KEY[p])}
              </option>
            ))}
          </select>
          <span
            className="priority-badge"
            style={{ borderColor: PRIORITY_COLORS[task.priority], color: PRIORITY_COLORS[task.priority] }}
          >
            {t(lang, PRIORITY_LABEL_KEY[task.priority])}
          </span>
        </label>
      </div>
      <div className="form-row">
        <label>
          {t(lang, 'startDate')}
          <input
            type="date"
            value={task.startDate ?? ''}
            onChange={(e) => updateTask(task.id, { startDate: e.target.value || null })}
          />
        </label>
        <label>
          {t(lang, 'dueDate')}
          <input
            type="date"
            value={task.dueDate ?? ''}
            onChange={(e) => updateTask(task.id, { dueDate: e.target.value || null })}
          />
        </label>
      </div>
      <div className="form-row">
        <label>
          {t(lang, 'progress')}: {task.progress}%
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={task.progress}
            onChange={(e) => updateTask(task.id, { progress: Number(e.target.value) })}
          />
        </label>
        <label>
          {t(lang, 'estimate')}
          <input
            type="number"
            min={0}
            step={0.5}
            value={task.estimateHours ?? ''}
            onChange={(e) =>
              updateTask(task.id, {
                estimateHours: e.target.value === '' ? null : Number(e.target.value),
              })
            }
          />
        </label>
      </div>
      <label>
        {t(lang, 'parentTask')}
        <select
          value={task.parentId ?? ''}
          onChange={(e) => {
            const ok = updateTask(task.id, { parentId: e.target.value || null });
            setError(ok ? '' : t(lang, 'parentCycleError'));
          }}
        >
          <option value="">{t(lang, 'none')}</option>
          {parentCandidates.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
            </option>
          ))}
        </select>
      </label>

      <div className="detail-section">
        <strong>{t(lang, 'tags')}</strong>
        <div className="tag-list">
          {taskTags.map((tag) => (
            <span key={tag.id} className="tag-chip" style={{ borderColor: tag.color, background: `color-mix(in srgb, ${tag.color} 16%, transparent)` }}>
              <span className="tag-dot" style={{ background: tag.color }} />
              {tag.name}
              <button
                className="icon-btn"
                onClick={() =>
                  updateTask(task.id, { tagIds: task.tagIds.filter((x) => x !== tag.id) })
                }
              >
                <Icon name="close" size={16} />
              </button>
            </span>
          ))}
        </div>
        <div className="inline-form">
          <select
            value=""
            aria-label={t(lang, 'tags')}
            onChange={(e) => {
              const id = e.target.value;
              if (id && !task.tagIds.includes(id)) {
                updateTask(task.id, { tagIds: [...task.tagIds, id] });
              }
            }}
          >
            <option value="">{lang === 'ja' ? '既存のタグから選ぶ' : 'Choose an existing tag'}</option>
            {data.tags
              .filter((tag) => tag.projectId === task.projectId && !task.tagIds.includes(tag.id))
              .map((tag) => (
                <option key={tag.id} value={tag.id}>{tag.name}</option>
              ))}
          </select>
          <input
            value={tagName}
            placeholder={t(lang, 'tagName')}
            onChange={(e) => setTagName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tagName.trim()) {
                const id = createTag(tagName.trim(), '#0891b2', task.projectId);
                if (!task.tagIds.includes(id)) {
                  updateTask(task.id, { tagIds: [...task.tagIds, id] });
                }
                setTagName('');
              }
            }}
          />
        </div>
      </div>

      <div className="detail-section">
        <strong>{t(lang, 'subtasks')} ({subtasks.length})</strong>
        {subtasks.map((sub) => (
          <button key={sub.id} className="link-btn block" onClick={() => onSelectTask(sub.id)}>
            {sub.title}（{sub.progress}%）
          </button>
        ))}
        <div className="inline-form">
          <input
            value={subtaskTitle}
            placeholder={t(lang, 'subtaskName')}
            onChange={(e) => setSubtaskTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && subtaskTitle.trim()) {
                createTask({
                  projectId: task.projectId,
                  parentId: task.id,
                  title: subtaskTitle.trim(),
                  statusId: task.statusId,
                });
                setSubtaskTitle('');
              }
            }}
          />
        </div>
      </div>

      <div className="detail-section">
        <strong className="section-heading"><Icon name="smart_toy" size={16} />{t(lang, 'decompose')}</strong>
        <p className="muted small">
          {t(lang, 'decomposeNote')}
        </p>
        <textarea
          rows={4}
          value={decomposeText}
          placeholder={t(lang, 'decomposePlaceholder')}
          onChange={(e) => setDecomposeText(e.target.value)}
        />
        <button className="btn-with-icon" onClick={() => setDecomposePreview(decomposeLocally(decomposeText))}>
          <Icon name="smart_toy" />
          {t(lang, 'preview')}
        </button>
        {decomposePreview && (
          <div className="decompose-preview">
            {decomposePreview.length === 0 && <div className="muted">{t(lang, 'noCandidates')}</div>}
            {decomposePreview.map((item, i) => (
              <div key={i} className="decompose-item">
                <input
                  value={item.title}
                  onChange={(e) => {
                    const next = [...decomposePreview];
                    next[i] = { ...next[i], title: e.target.value };
                    setDecomposePreview(next);
                  }}
                />
                <span className="muted">
                  {item.estimateHours != null ? `${item.estimateHours}h` : '-'}
                </span>
                <button
                  className="icon-btn"
                  onClick={() =>
                    setDecomposePreview(decomposePreview.filter((_, j) => j !== i))
                  }
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            {decomposePreview.length > 0 && (
              <button
                onClick={() => {
                  createSubtasksBulk(
                    task.id,
                    decomposePreview.filter((x) => x.title.trim()),
                  );
                  setDecomposePreview(null);
                  setDecomposeText('');
                }}
              >
                {t(lang, 'createAll')}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="detail-section">
        <strong>{t(lang, 'dependencies')}</strong>
        {predecessors.map((d) => (
          <div key={d.id} className="inline-row">
            <span>{t(lang, 'predecessor')}: {taskTitle(d.predecessorId)}</span>
            <button className="icon-btn" onClick={() => deleteDependency(d.id)}><Icon name="close" size={16} /></button>
          </div>
        ))}
        {successors.map((d) => (
          <div key={d.id} className="inline-row">
            <span>{t(lang, 'successor')}: {taskTitle(d.successorId)}</span>
            <button className="icon-btn" onClick={() => deleteDependency(d.id)}><Icon name="close" size={16} /></button>
          </div>
        ))}
        <div className="inline-form">
          <select value={predecessorId} onChange={(e) => setPredecessorId(e.target.value)}>
            <option value="">{t(lang, 'selectPredecessor')}</option>
            {data.tasks
              .filter((x) => x.id !== task.id && x.projectId === task.projectId)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
          </select>
          <button
            disabled={!predecessorId}
            onClick={() => {
              const ok = addDependency(predecessorId, task.id);
              setError(ok ? '' : t(lang, 'dependencyError'));
              if (ok) setPredecessorId('');
            }}
          >
            {t(lang, 'add')}
          </button>
        </div>
      </div>

      <div className="detail-section">
        <strong className="section-heading"><Icon name="alarm" size={16} />{t(lang, 'reminders')}</strong>
        {reminders.map((r) => (
          <div key={r.id} className="inline-form">
            <span>
              {r.status === 'acknowledged'
                ? tf(lang, 'acknowledgedAt', { time: r.acknowledgedAt
                  ? new Date(r.acknowledgedAt).toLocaleTimeString(localeOf(lang), { hour: '2-digit', minute: '2-digit' }) : '' })
                : r.status === 'scheduled' && r.snoozeCount > 0
                  ? tf(lang, 'snoozedNext', { time: new Date(r.remindAt).toLocaleTimeString(localeOf(lang), { hour: '2-digit', minute: '2-digit' }) })
                  : new Date(r.remindAt).toLocaleString(localeOf(lang))}
            </span>
            {r.snoozeCount > 0 && <small className="muted">
              {tf(lang, 'snoozeCount', { count: r.snoozeCount })}
            </small>}
            {r.status !== 'acknowledged' && <ReminderActions id={r.id} lang={lang} />}
            <button className="icon-btn" aria-label={t(lang, 'delete')} onClick={() => deleteReminder(r.id)}><Icon name="close" size={16} /></button>
          </div>
        ))}
        <div className="inline-form">
          <input
            type="datetime-local"
            value={reminderAt}
            onChange={(e) => setReminderAt(e.target.value)}
          />
          <button
            disabled={!reminderAt}
            onClick={() => {
              createReminder(task.id, new Date(reminderAt).toISOString());
              setReminderAt('');
            }}
          >
            {t(lang, 'add')}
          </button>
        </div>
      </div>

      <div className="detail-section">
        <strong className="section-heading"><Icon name="library_books" size={16} />{t(lang, 'linkedDocs')}</strong>
        {links.map((l) => {
          const doc = data.documents.find((d) => d.id === l.documentId);
          return (
            <div key={l.id} className="inline-row">
              <button className="link-btn" onClick={onOpenDoc}>
                {doc?.title ?? t(lang, 'deletedItem')}
              </button>
              <button className="icon-btn" onClick={() => unlinkDocTask(l.id)}><Icon name="close" size={16} /></button>
            </div>
          );
        })}
        <div className="inline-form">
          <select value={linkDocId} onChange={(e) => setLinkDocId(e.target.value)}>
            <option value="">{t(lang, 'selectDocument')}</option>
            {data.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
          <button
            disabled={!linkDocId}
            onClick={() => {
              linkDocTask(linkDocId, task.id);
              setLinkDocId('');
            }}
          >
            {t(lang, 'link')}
          </button>
        </div>
      </div>

      <div className="detail-section">
        <strong className="section-heading"><Icon name="attach_file" size={16} />{t(lang, 'attachments')} ({attachments.length})</strong>
        {attachmentError && <div className="error-box" role="alert">{attachmentError}</div>}
        {attachments.length === 0 && (
          <div className="muted small">{t(lang, 'noAttachments')}</div>
        )}
        {attachments.map((a) => (
          <div key={a.id} className="attachment-item">
            {a.mimeType.startsWith('image/') && (
              <img
                className="attachment-thumb"
                src={`data:${a.mimeType};base64,${a.dataBase64}`}
                alt={a.fileName}
              />
            )}
            <span className="attachment-meta">
              <span className="attachment-name" title={a.fileName}>{a.fileName}</span>
              <span className="muted small">
                {formatBytes(a.size)}
                {a.createdAt
                  ? ` / ${new Date(a.createdAt).toLocaleString(localeOf(lang))}`
                  : ''}
              </span>
            </span>
            <button className="btn-with-icon" onClick={() => downloadAttachment(a)}><Icon name="download" size={16} />{t(lang, 'download')}</button>
            <button
              className="icon-btn danger"
              title={t(lang, 'delete')}
              aria-label={t(lang, 'delete')}
              onClick={() => {
                if (window.confirm(tf(lang, 'confirmDeleteAttachment', { name: a.fileName }))) {
                  deleteAttachment(a.id);
                }
              }}
            >
              <Icon name="delete" size={16} />
            </button>
          </div>
        ))}
        <div className="inline-form">
          <button className="btn-with-icon" onClick={() => fileInputRef.current?.click()}>
            <Icon name="attach_file" />
            {t(lang, 'addAttachment')}
          </button>
          <span className="muted small">{t(lang, 'attachmentLimitNote')}</span>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files?.length) void attachFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <button
        className="danger-btn btn-with-icon"
        onClick={() => {
          if (window.confirm(tf(lang, 'confirmDeleteTaskWithSubtasks', { name: task.title }))) {
            deleteTask(task.id);
            onSelectTask(null);
          }
        }}
      >
        <Icon name="delete" />
        {t(lang, 'delete')}
      </button>
    </aside>
  );
}
