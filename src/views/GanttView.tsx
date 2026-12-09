import { useMemo, useState } from 'react';
import type { AppData, Id, Task } from '../types';
import { t } from '../i18n';
import { createMilestone, deleteMilestone, updateSettings } from '../data/store';
import { isTaskDone, todayStr } from '../data/selectors';

interface Props {
  data: AppData;
  projectId: Id | null;
  tasks: Task[];
  onSelectTask: (id: Id) => void;
}

const DAY_MS = 24 * 3600 * 1000;
const ROW_HEIGHT = 28;
const LABEL_WIDTH = 220;

function parseDate(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export default function GanttView({ data, projectId, tasks, onSelectTask }: Props) {
  const lang = data.settings.language;
  const [milestoneName, setMilestoneName] = useState('');
  const [milestoneDate, setMilestoneDate] = useState(todayStr());
  const [dayWidth, setDayWidth] = useState(24);

  const datedTasks = tasks.filter((x) => x.startDate || x.dueDate);
  const milestones = projectId
    ? data.milestones.filter((m) => m.projectId === projectId)
    : data.milestones;

  const range = useMemo(() => {
    const points: number[] = [parseDate(todayStr())];
    datedTasks.forEach((x) => {
      if (x.startDate) points.push(parseDate(x.startDate));
      if (x.dueDate) points.push(parseDate(x.dueDate));
    });
    milestones.forEach((m) => points.push(parseDate(m.date)));
    const min = Math.min(...points) - 3 * DAY_MS;
    const max = Math.max(...points) + 7 * DAY_MS;
    return { min, max, days: Math.max(14, Math.round((max - min) / DAY_MS)) };
  }, [datedTasks, milestones]);

  const x = (ms: number) => LABEL_WIDTH + ((ms - range.min) / DAY_MS) * dayWidth;
  const width = LABEL_WIDTH + range.days * dayWidth;
  const height = (datedTasks.length + 1) * ROW_HEIGHT + 8;

  const rowIndex = new Map<Id, number>();
  datedTasks.forEach((task, i) => rowIndex.set(task.id, i));

  const barRange = (task: Task) => {
    const start = parseDate(task.startDate ?? (task.dueDate as string));
    const end = parseDate(task.dueDate ?? (task.startDate as string)) + DAY_MS;
    return { start, end: Math.max(end, start + DAY_MS) };
  };

  const todayX = x(parseDate(todayStr()));

  return (
    <div className="view">
      <div className="view-actions">
        <label>
          {t(lang, 'zoom')}
          <input
            type="range"
            min={8}
            max={48}
            step={4}
            value={dayWidth}
            onChange={(e) => setDayWidth(Number(e.target.value))}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={data.settings.autoReschedule !== false}
            onChange={(e) => updateSettings({ autoReschedule: e.target.checked })}
          />
          {t(lang, 'autoReschedule')}
        </label>
        {projectId && (
          <span className="inline-form">
            <input
              value={milestoneName}
              placeholder={t(lang, 'milestones')}
              onChange={(e) => setMilestoneName(e.target.value)}
            />
            <input
              type="date"
              value={milestoneDate}
              onChange={(e) => setMilestoneDate(e.target.value)}
            />
            <button
              disabled={!milestoneName.trim() || !milestoneDate}
              onClick={() => {
                createMilestone(projectId, milestoneName.trim(), milestoneDate);
                setMilestoneName('');
              }}
            >
              {t(lang, 'addMilestone')}
            </button>
          </span>
        )}
      </div>

      {milestones.length > 0 && (
        <div className="milestone-list">
          {milestones.map((m) => (
            <span key={m.id} className="tag-chip">
              ◆ {m.name}（{m.date}）
              <button className="icon-btn" onClick={() => deleteMilestone(m.id)}>
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {datedTasks.length === 0 ? (
        <div className="muted">
          {t(lang, 'ganttEmpty')}
        </div>
      ) : (
        <div className="gantt-scroll">
          <svg width={width} height={height} className="gantt-svg">
            {/* 日付ヘッダーと縦グリッド */}
            {Array.from({ length: range.days + 1 }, (_, i) => {
              const ms = range.min + i * DAY_MS;
              const d = new Date(ms);
              const isWeekend = d.getDay() === 0 || d.getDay() === 6;
              return (
                <g key={i}>
                  <line
                    x1={x(ms)}
                    y1={ROW_HEIGHT}
                    x2={x(ms)}
                    y2={height}
                    className={isWeekend ? 'gantt-grid weekend' : 'gantt-grid'}
                  />
                  {dayWidth >= 16 && (
                    <text x={x(ms) + 2} y={ROW_HEIGHT - 8} className="gantt-date">
                      {formatDate(ms)}
                    </text>
                  )}
                </g>
              );
            })}
            {/* 今日線 */}
            <line x1={todayX} y1={0} x2={todayX} y2={height} className="gantt-today" />
            <text x={todayX + 2} y={12} className="gantt-today-label">{t(lang, 'today')}</text>
            {/* マイルストーン */}
            {milestones.map((m) => {
              const mx = x(parseDate(m.date)) + dayWidth / 2;
              return (
                <g key={m.id}>
                  <line x1={mx} y1={ROW_HEIGHT} x2={mx} y2={height} className="gantt-milestone-line" />
                  <polygon
                    points={`${mx},${ROW_HEIGHT + 2} ${mx + 6},${ROW_HEIGHT + 10} ${mx},${ROW_HEIGHT + 18} ${mx - 6},${ROW_HEIGHT + 10}`}
                    className="gantt-milestone"
                  />
                  <title>{`${m.name} (${m.date})`}</title>
                </g>
              );
            })}
            {/* 依存線 */}
            {data.dependencies.map((dep) => {
              const fromRow = rowIndex.get(dep.predecessorId);
              const toRow = rowIndex.get(dep.successorId);
              if (fromRow === undefined || toRow === undefined) return null;
              const fromTask = datedTasks[fromRow];
              const toTask = datedTasks[toRow];
              const x1 = x(barRange(fromTask).end);
              const y1 = (fromRow + 1) * ROW_HEIGHT + ROW_HEIGHT / 2;
              const x2 = x(barRange(toTask).start);
              const y2 = (toRow + 1) * ROW_HEIGHT + ROW_HEIGHT / 2;
              const midX = Math.max(x1 + 8, x2 - 8);
              return (
                <path
                  key={dep.id}
                  d={`M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`}
                  className="gantt-dependency"
                  markerEnd="url(#gantt-arrow)"
                />
              );
            })}
            <defs>
              <marker id="gantt-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <polygon points="0,0 8,4 0,8" className="gantt-arrow-head" />
              </marker>
            </defs>
            {/* タスクバー */}
            {datedTasks.map((task, i) => {
              const { start, end } = barRange(task);
              const bx = x(start);
              const bw = Math.max(dayWidth, x(end) - bx);
              const by = (i + 1) * ROW_HEIGHT + 5;
              const project = data.projects.find((p) => p.id === task.projectId);
              const done = isTaskDone(data, task);
              return (
                <g key={task.id} className="gantt-row" onClick={() => onSelectTask(task.id)}>
                  <text x={4} y={by + 13} className="gantt-label">
                    {task.title.length > 24 ? `${task.title.slice(0, 24)}…` : task.title}
                  </text>
                  <rect
                    className="gantt-bar"
                    style={{ animationDelay: `${Math.min(i, 20) * 40}ms` }}
                    x={bx}
                    y={by}
                    width={bw}
                    height={ROW_HEIGHT - 10}
                    rx={3}
                    fill={project?.color ?? '#2563eb'}
                    opacity={done ? 0.45 : 0.85}
                  />
                  {task.progress > 0 && (
                    <rect
                      className="gantt-progress"
                      style={{ animationDelay: `${120 + Math.min(i, 20) * 40}ms` }}
                      x={bx}
                      y={by}
                      width={(bw * task.progress) / 100}
                      height={ROW_HEIGHT - 10}
                      rx={3}
                      fill="#111827"
                      opacity={0.35}
                    />
                  )}
                  <title>{`${task.title} (${task.startDate ?? '-'} 〜 ${task.dueDate ?? '-'}, ${task.progress}%)`}</title>
                </g>
              );
            })}
          </svg>
        </div>
      )}
      <p className="muted small">
        {t(lang, 'ganttAutoNote')}
      </p>
    </div>
  );
}
