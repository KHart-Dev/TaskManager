import { useMemo, useState } from 'react';
import ReminderActions from './ReminderActions';
import type { AppData, Id, Priority } from '../types';
import { t } from '../i18n';
import {
  addDependency,
  createReminder,
  createSubtasksBulk,
  createTag,
  createTask,
  decomposeLocally,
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

  const forbiddenParents = useMemo(
    () => (task ? selfAndDescendantIds(data.tasks, task.id) : new Set<Id>()),
    [data.tasks, task],
  );

  if (!task) {
    return (
      <aside className="detail-panel">
        <button onClick={onClose}>{t(lang, 'close')}</button>
        <p className="muted">タスクが見つかりません。</p>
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

  const taskTitle = (id: Id) => data.tasks.find((x) => x.id === id)?.title ?? '(削除済み)';

  return (
    <aside className="detail-panel">
      <div className="detail-header">
        <strong>{t(lang, 'taskDetail')}</strong>
        <button className="icon-btn" onClick={onClose}>✕</button>
      </div>
      {error && <div className="error-box">{error}</div>}

      <label>
        {t(lang, 'title')}
        <input
          value={task.title}
          onChange={(e) => updateTask(task.id, { title: e.target.value })}
        />
      </label>
      <label>
        {t(lang, 'description')}
        <textarea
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
            setError(ok ? '' : '循環参照になるため親タスクを変更できません。');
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
            <span key={tag.id} className="tag-chip" style={{ borderColor: tag.color }}>
              {tag.name}
              <button
                className="icon-btn"
                onClick={() =>
                  updateTask(task.id, { tagIds: task.tagIds.filter((x) => x !== tag.id) })
                }
              >
                ✕
              </button>
            </span>
          ))}
        </div>
        <div className="inline-form">
          <input
            value={tagName}
            placeholder="タグ名"
            onChange={(e) => setTagName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tagName.trim()) {
                const id = createTag(tagName.trim(), '#0891b2');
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
            placeholder="サブタスク名"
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
        <strong>{t(lang, 'decompose')}</strong>
        <p className="muted small">
          AIプロバイダーは未接続です。入力した行をそのままサブタスク候補にする
          ローカル簡易分解です（末尾の「(2h)」は見積もりとして解釈）。
        </p>
        <textarea
          rows={4}
          value={decomposeText}
          placeholder={'1行に1タスク\n調査 (2h)\n実装 (4h)'}
          onChange={(e) => setDecomposeText(e.target.value)}
        />
        <button onClick={() => setDecomposePreview(decomposeLocally(decomposeText))}>
          プレビュー
        </button>
        {decomposePreview && (
          <div className="decompose-preview">
            {decomposePreview.length === 0 && <div className="muted">候補がありません。</div>}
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
                  ✕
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
                確認して一括作成
              </button>
            )}
          </div>
        )}
      </div>

      <div className="detail-section">
        <strong>{t(lang, 'dependencies')}</strong>
        {predecessors.map((d) => (
          <div key={d.id} className="inline-row">
            <span>先行: {taskTitle(d.predecessorId)}</span>
            <button className="icon-btn" onClick={() => deleteDependency(d.id)}>✕</button>
          </div>
        ))}
        {successors.map((d) => (
          <div key={d.id} className="inline-row">
            <span>後続: {taskTitle(d.successorId)}</span>
            <button className="icon-btn" onClick={() => deleteDependency(d.id)}>✕</button>
          </div>
        ))}
        <div className="inline-form">
          <select value={predecessorId} onChange={(e) => setPredecessorId(e.target.value)}>
            <option value="">先行タスクを選択</option>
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
              setError(ok ? '' : '循環参照または重複のため依存関係を追加できません。');
              if (ok) setPredecessorId('');
            }}
          >
            追加
          </button>
        </div>
      </div>

      <div className="detail-section">
        <strong>{t(lang, 'reminders')}</strong>
        {reminders.map((r) => (
          <div key={r.id} className="inline-form">
            <span>
              {r.status === 'acknowledged'
                ? `${lang === 'ja' ? '確認済み' : 'Acknowledged'} ${r.acknowledgedAt
                  ? new Date(r.acknowledgedAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) : ''}`
                : r.status === 'scheduled' && r.snoozeCount > 0
                  ? `${lang === 'ja' ? '延期中（次回' : 'Snoozed (next'} ${new Date(r.remindAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })})`
                  : new Date(r.remindAt).toLocaleString(lang)}
            </span>
            {r.snoozeCount > 0 && <small className="muted">
              {lang === 'ja' ? `延期 ${r.snoozeCount}回` : `Snoozed ${r.snoozeCount}×`}
            </small>}
            {r.status !== 'acknowledged' && <ReminderActions id={r.id} lang={lang} />}
            <button className="icon-btn" aria-label={t(lang, 'delete')} onClick={() => deleteReminder(r.id)}>✕</button>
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
            追加
          </button>
        </div>
      </div>

      <div className="detail-section">
        <strong>{t(lang, 'linkedDocs')}</strong>
        {links.map((l) => {
          const doc = data.documents.find((d) => d.id === l.documentId);
          return (
            <div key={l.id} className="inline-row">
              <button className="link-btn" onClick={onOpenDoc}>
                {doc?.title ?? '(削除済み)'}
              </button>
              <button className="icon-btn" onClick={() => unlinkDocTask(l.id)}>✕</button>
            </div>
          );
        })}
        <div className="inline-form">
          <select value={linkDocId} onChange={(e) => setLinkDocId(e.target.value)}>
            <option value="">ドキュメントを選択</option>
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
            リンク
          </button>
        </div>
      </div>

      <button
        className="danger-btn"
        onClick={() => {
          if (window.confirm(`「${task.title}」とサブタスクを削除しますか？`)) {
            deleteTask(task.id);
            onSelectTask(null);
          }
        }}
      >
        {t(lang, 'delete')}
      </button>
    </aside>
  );
}
