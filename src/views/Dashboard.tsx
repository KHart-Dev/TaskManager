import type { AppData, Id } from '../types';
import Icon from '../components/Icon';
import { t } from '../i18n';
import { isTaskDone, projectName, statusName, todayStr } from '../data/selectors';

interface Props {
  data: AppData;
  onSelectTask: (id: Id) => void;
  onOpenProject: (id: Id) => void;
}

export default function Dashboard({ data, onSelectTask, onOpenProject }: Props) {
  const lang = data.settings.language;
  const today = todayStr();
  const in7days = new Date(Date.now() + 7 * 24 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);

  const open = data.tasks.filter((x) => !isTaskDone(data, x));
  const done = data.tasks.filter((x) => isTaskDone(data, x));
  const overdue = open.filter((x) => x.dueDate && x.dueDate < today);
  const dueToday = open.filter((x) => x.dueDate === today);
  const dueSoon = open.filter(
    (x) => x.dueDate && x.dueDate > today && x.dueDate <= in7days,
  );

  const taskList = (tasks: typeof open) =>
    tasks.length === 0 ? (
      <div className="empty-state"><Icon name="task_alt" size={48} /><span>{t(lang, 'noTasks')}</span></div>
    ) : (
      tasks.map((x) => (
        <button key={x.id} className="link-btn block" onClick={() => onSelectTask(x.id)}>
          {x.title}
          <span className="muted">
            {' '}
            [{projectName(data, x.projectId)} / {statusName(data, x.statusId)}
            {x.dueDate ? ` / ${x.dueDate}` : ''}]
          </span>
        </button>
      ))
    );

  return (
    <div className="view dashboard">
      <div className="stat-row">
        <div className="stat-card">
          <div className="stat-value">{data.tasks.length}</div>
          <div className="stat-label">{t(lang, 'totalTasks')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{done.length}</div>
          <div className="stat-label">{t(lang, 'completedTasks')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{overdue.length}</div>
          <div className="stat-label">{t(lang, 'overdue')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{dueToday.length}</div>
          <div className="stat-label">{t(lang, 'dueToday')}</div>
        </div>
      </div>

      <div className="dashboard-grid">
        <section className="panel">
          <h3>{t(lang, 'overdue')}</h3>
          {taskList(overdue)}
        </section>
        <section className="panel">
          <h3>{t(lang, 'dueToday')}</h3>
          {taskList(dueToday)}
        </section>
        <section className="panel">
          <h3>{t(lang, 'dueSoonWithin7')}</h3>
          {taskList(dueSoon)}
        </section>
        <section className="panel">
          <h3>{t(lang, 'projects')}</h3>
          {data.projects.length === 0 && (
            <div className="empty-state"><Icon name="folder" size={48} /><span>{t(lang, 'noProjectsHint')}</span></div>
          )}
          {data.projects.map((p) => {
            const tasks = data.tasks.filter((x) => x.projectId === p.id);
            const doneCount = tasks.filter((x) => isTaskDone(data, x)).length;
            const pct = tasks.length === 0 ? 0 : Math.round((doneCount / tasks.length) * 100);
            return (
              <button key={p.id} className="link-btn block" onClick={() => onOpenProject(p.id)}>
                <span className="color-dot" style={{ background: p.color }} />
                {p.name}
                <span className="muted">
                  {' '}
                  {doneCount}/{tasks.length} ({pct}%)
                </span>
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
}
