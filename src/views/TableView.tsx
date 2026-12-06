import { useState } from 'react';
import Icon from '../components/Icon';
import type { AppData, Id, Task } from '../types';
import { t } from '../i18n';
import { PRIORITY_COLORS, PRIORITY_ORDER, projectName, statusName } from '../data/selectors';
import { useTaskContextMenu } from '../components/TaskContextMenu';

interface Props {
  data: AppData;
  tasks: Task[];
  onSelectTask: (id: Id | null) => void;
}

type SortColumn = 'title' | 'project' | 'status' | 'priority' | 'startDate' | 'dueDate' | 'progress' | 'estimate';

const PRIORITY_LABEL_KEY = {
  low: 'priorityLow',
  medium: 'priorityMedium',
  high: 'priorityHigh',
  urgent: 'priorityUrgent',
} as const;

export default function TableView({ data, tasks, onSelectTask }: Props) {
  const lang = data.settings.language;
  const [sortColumn, setSortColumn] = useState<SortColumn>('dueDate');
  const [ascending, setAscending] = useState(true);
  const contextMenu = useTaskContextMenu(data, onSelectTask);

  const sorted = [...tasks].sort((a, b) => {
    let cmp = 0;
    switch (sortColumn) {
      case 'title':
        cmp = a.title.localeCompare(b.title);
        break;
      case 'project':
        cmp = projectName(data, a.projectId).localeCompare(projectName(data, b.projectId));
        break;
      case 'status':
        cmp = statusName(data, a.statusId).localeCompare(statusName(data, b.statusId));
        break;
      case 'priority':
        cmp = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
        break;
      case 'startDate':
        cmp = (a.startDate ?? '9999-12-31').localeCompare(b.startDate ?? '9999-12-31');
        break;
      case 'dueDate':
        cmp = (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31');
        break;
      case 'progress':
        cmp = a.progress - b.progress;
        break;
      case 'estimate':
        cmp = (a.estimateHours ?? -1) - (b.estimateHours ?? -1);
        break;
    }
    return ascending ? cmp : -cmp;
  });

  const header = (column: SortColumn, label: string) => (
    <th
      className="sortable"
      onClick={() => {
        if (sortColumn === column) setAscending(!ascending);
        else {
          setSortColumn(column);
          setAscending(true);
        }
      }}
    >
      {label}
      {sortColumn === column ? (ascending ? ' ▲' : ' ▼') : ''}
    </th>
  );

  return (
    <div className="view">
      {tasks.length === 0 ? (
        <div className="empty-state"><Icon name="table_chart" size={48} /><span>{t(lang, 'noTasks')}</span></div>
      ) : (
        <table className="task-table">
          <thead>
            <tr>
              {header('title', t(lang, 'title'))}
              {header('project', t(lang, 'projects'))}
              {header('status', t(lang, 'status'))}
              {header('priority', t(lang, 'priority'))}
              {header('startDate', t(lang, 'startDate'))}
              {header('dueDate', t(lang, 'dueDate'))}
              {header('progress', t(lang, 'progress'))}
              {header('estimate', t(lang, 'estimate'))}
              <th>{t(lang, 'tags')}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((task) => (
              <tr
                key={task.id}
                onClick={() => onSelectTask(task.id)}
                onContextMenu={(e) => contextMenu.open(e, task)}
                className="clickable-row"
              >
                <td>{task.title}</td>
                <td>{projectName(data, task.projectId)}</td>
                <td>{statusName(data, task.statusId)}</td>
                <td>
                  <span
                    className="priority-badge"
                    style={{
                      borderColor: PRIORITY_COLORS[task.priority],
                      color: PRIORITY_COLORS[task.priority],
                    }}
                  >
                    {t(lang, PRIORITY_LABEL_KEY[task.priority])}
                  </span>
                </td>
                <td>{task.startDate ?? '-'}</td>
                <td>{task.dueDate ?? '-'}</td>
                <td>{task.progress}%</td>
                <td>{task.estimateHours != null ? `${task.estimateHours}h` : '-'}</td>
                <td>
                  {data.tags
                    .filter((tag) => task.tagIds.includes(tag.id))
                    .map((tag) => tag.name)
                    .join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {contextMenu.element}
    </div>
  );
}
