import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AppData, Id, Priority, Task } from '../types';
import { t, tf } from '../i18n';
import { createTask, deleteTask, duplicateTask, updateTask } from '../data/store';
import { PRIORITY_COLORS, projectStatuses } from '../data/selectors';
import Icon, { type IconName } from './Icon';

/**
 * タスク用コンテキストメニュー（右クリック）。
 * カンバンのカード、ツリーの行、テーブルの行で共通利用する。
 * 使い方: const menu = useTaskContextMenu(data, onSelectTask);
 *         要素の onContextMenu={(e) => menu.open(e, task)} とし、
 *         ビューの末尾で {menu.element} を描画する。
 */

interface MenuState {
  taskId: Id;
  x: number;
  y: number;
}

interface MenuItem {
  key: string;
  label: string;
  checked?: boolean;
  danger?: boolean;
  icon?: IconName;
  colorDot?: string;
  action: () => void;
}

type MenuEntry = MenuItem | { key: string; header: string } | { key: string; separator: true };

const PRIORITIES: Array<{ value: Priority; labelKey: 'priorityUrgent' | 'priorityHigh' | 'priorityMedium' | 'priorityLow' }> = [
  { value: 'urgent', labelKey: 'priorityUrgent' },
  { value: 'high', labelKey: 'priorityHigh' },
  { value: 'medium', labelKey: 'priorityMedium' },
  { value: 'low', labelKey: 'priorityLow' },
];

export function useTaskContextMenu(
  data: AppData,
  onSelectTask: (id: Id | null) => void,
) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const open = useCallback((event: React.MouseEvent, task: Task) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ taskId: task.id, x: event.clientX, y: event.clientY });
  }, []);

  const task = menu ? data.tasks.find((x) => x.id === menu.taskId) : undefined;
  const element =
    menu && task ? (
      <TaskContextMenu
        data={data}
        task={task}
        x={menu.x}
        y={menu.y}
        onClose={close}
        onSelectTask={onSelectTask}
      />
    ) : null;

  return { open, close, isOpen: menu !== null, element };
}

interface Props {
  data: AppData;
  task: Task;
  x: number;
  y: number;
  onClose: () => void;
  onSelectTask: (id: Id | null) => void;
}

function TaskContextMenu({ data, task, x, y, onClose, onSelectTask }: Props) {
  const lang = data.settings.language;
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const [highlight, setHighlight] = useState(0);

  const entries = useMemo<MenuEntry[]>(() => {
    const statuses = projectStatuses(data, task.projectId);
    const run = (action: () => void) => () => {
      action();
      onClose();
    };
    return [
      {
        key: 'open',
        icon: 'open_in_new',
        label: t(lang, 'openDetail'),
        action: run(() => onSelectTask(task.id)),
      },
      { key: 'sep-status', separator: true },
      { key: 'header-status', header: t(lang, 'status') },
      ...statuses.map<MenuEntry>((status) => ({
        key: `status-${status.id}`,
        label: status.name,
        checked: task.statusId === status.id,
        colorDot: status.color,
        action: run(() => updateTask(task.id, { statusId: status.id })),
      })),
      { key: 'sep-priority', separator: true },
      { key: 'header-priority', header: t(lang, 'priority') },
      ...PRIORITIES.map<MenuEntry>(({ value, labelKey }) => ({
        key: `priority-${value}`,
        label: t(lang, labelKey),
        checked: task.priority === value,
        colorDot: PRIORITY_COLORS[value],
        action: run(() => updateTask(task.id, { priority: value })),
      })),
      { key: 'sep-actions', separator: true },
      {
        key: 'add-subtask',
        icon: 'add_task',
        label: t(lang, 'addSubtask'),
        action: run(() => {
          const id = createTask({
            projectId: task.projectId,
            parentId: task.id,
            title: t(lang, 'newSubtask'),
            statusId: task.statusId,
          });
          onSelectTask(id);
        }),
      },
      {
        key: 'duplicate',
        icon: 'content_copy',
        label: t(lang, 'duplicate'),
        action: run(() => {
          const id = duplicateTask(task.id, t(lang, 'copySuffix'));
          if (id) onSelectTask(id);
        }),
      },
      {
        key: 'delete',
        icon: 'delete',
        label: t(lang, 'delete'),
        danger: true,
        action: run(() => {
          const message = tf(lang, 'confirmDeleteTaskMenu', { name: task.title });
          if (window.confirm(message)) {
            deleteTask(task.id);
            onSelectTask(null);
          }
        }),
      },
    ];
  }, [data, task, lang, onClose, onSelectTask]);

  const items = entries.filter((e): e is MenuItem => 'action' in e);

  // 画面端で見切れないよう、描画後に実寸で位置を調整する
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 4;
    const left = Math.max(margin, Math.min(x, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(y, window.innerHeight - rect.height - margin));
    setPosition({ left, top });
    el.focus();
  }, [x, y]);

  // Esc・外側クリック・スクロール・リサイズで閉じる。
  // Esc はキャプチャ段階で止め、詳細パネルより先にメニューを閉じる。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onScrollOrResize = () => onClose();
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [onClose]);

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setHighlight((prev) => (prev + delta + items.length) % items.length);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      items[highlight]?.action();
    }
  };

  let itemIndex = -1;
  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={task.title}
      tabIndex={-1}
      style={{ left: position.left, top: position.top }}
      onKeyDown={onMenuKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry) => {
        if ('separator' in entry) {
          return <div key={entry.key} className="context-menu-separator" role="separator" />;
        }
        if ('header' in entry) {
          return (
            <div key={entry.key} className="context-menu-header">
              {entry.header}
            </div>
          );
        }
        itemIndex += 1;
        const index = itemIndex;
        return (
          <button
            key={entry.key}
            type="button"
            role="menuitem"
            className={
              'context-menu-item' +
              (index === highlight ? ' highlighted' : '') +
              (entry.danger ? ' danger' : '')
            }
            onMouseEnter={() => setHighlight(index)}
            onClick={entry.action}
          >
            <span className="context-menu-check" aria-hidden="true">
              {entry.checked ? <Icon name="check" size={14} /> : null}
            </span>
            {entry.icon && <Icon name={entry.icon} size={16} />}
            {entry.colorDot && (
              <span className="color-dot" style={{ background: entry.colorDot }} />
            )}
            <span>{entry.label}</span>
          </button>
        );
      })}
    </div>
  );
}
