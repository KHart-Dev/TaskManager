import { useState } from 'react';
import type { AppData, Id, Task } from '../types';
import { localeOf, t } from '../i18n';
import { isTaskDone, todayStr } from '../data/selectors';

interface Props {
  data: AppData;
  tasks: Task[];
  onSelectTask: (id: Id) => void;
}

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function CalendarView({ data, tasks, onSelectTask }: Props) {
  const lang = data.settings.language;
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth()); // 0-11
  const today = todayStr();

  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(
      `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    );
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const moveMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  const tasksOn = (date: string) =>
    tasks.filter((x) => x.dueDate === date || x.startDate === date);
  const milestonesOn = (date: string) =>
    data.milestones.filter((m) => m.date === date);

  return (
    <div className="view">
      <div className="view-actions">
        <button onClick={() => moveMonth(-1)}>←</button>
        <strong>
          {new Date(year, month, 1).toLocaleDateString(localeOf(lang), {
            year: 'numeric',
            month: 'long',
          })}
        </strong>
        <button onClick={() => moveMonth(1)}>→</button>
        <button
          onClick={() => {
            setYear(now.getFullYear());
            setMonth(now.getMonth());
          }}
        >
          {t(lang, 'today')}
        </button>
      </div>
      <div className="calendar-grid calendar-header">
        {(lang === 'ja' ? WEEKDAYS_JA : WEEKDAYS_EN).map((w) => (
          <div key={w} className="calendar-weekday">
            {w}
          </div>
        ))}
      </div>
      <div className="calendar-grid">
        {cells.map((date, i) => (
          <div
            key={i}
            className={
              date === today ? 'calendar-cell today' : 'calendar-cell'
            }
          >
            {date && (
              <>
                <div className="calendar-day">{Number(date.slice(8, 10))}</div>
                {milestonesOn(date).map((m) => (
                  <div key={m.id} className="calendar-milestone" title={m.name}>
                    ◆ {m.name}
                  </div>
                ))}
                {tasksOn(date).map((task) => {
                  const project = data.projects.find((p) => p.id === task.projectId);
                  const done = isTaskDone(data, task);
                  return (
                    <button
                      key={task.id}
                      className={done ? 'calendar-task done' : 'calendar-task'}
                      style={{ borderLeftColor: project?.color ?? '#2563eb' }}
                      onClick={() => onSelectTask(task.id)}
                      title={`${task.title}（${task.dueDate === date ? t(lang, 'dueDate') : t(lang, 'startDate')}）`}
                    >
                      {task.dueDate === date ? t(lang, 'duePrefix') : t(lang, 'startPrefix')}
                      {task.title}
                    </button>
                  );
                })}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
