import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppData } from '../types';
import type { UiState, ViewKey } from '../uiState';
import { t } from '../i18n';

interface Props {
  data: AppData;
  setUi: (patch: Partial<UiState>) => void;
  onClose: () => void;
  onShowShortcuts: () => void;
  onNewTask: () => void;
  onShowHelp: () => void;
}

interface Command {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

const VIEWS: Array<{ key: ViewKey; labelKey: 'dashboard' | 'kanban' | 'tree' | 'table' | 'gantt' | 'calendar' | 'docsHub' | 'settings' }> = [
  { key: 'dashboard', labelKey: 'dashboard' },
  { key: 'kanban', labelKey: 'kanban' },
  { key: 'tree', labelKey: 'tree' },
  { key: 'table', labelKey: 'table' },
  { key: 'gantt', labelKey: 'gantt' },
  { key: 'calendar', labelKey: 'calendar' },
  { key: 'docs', labelKey: 'docsHub' },
  { key: 'settings', labelKey: 'settings' },
];

/** Ctrl+K / Cmd+K のコマンドパレット。移動と主要操作への最速の導線。 */
export default function CommandPalette({ data, setUi, onClose, onShowShortcuts, onNewTask, onShowHelp }: Props) {
  const lang = data.settings.language;
  const ja = lang === 'ja';
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    list.push({
      id: 'new-task',
      label: ja ? '新しいタスクを追加' : 'Add a new task',
      hint: 'n',
      run: () => {
        onClose();
        onNewTask();
      },
    });
    for (const view of VIEWS) {
      list.push({
        id: `view-${view.key}`,
        label: `${ja ? 'ビュー' : 'View'}: ${t(lang, view.labelKey)}`,
        hint: '',
        run: () => { setUi({ view: view.key }); onClose(); },
      });
    }
    for (const project of data.projects) {
      list.push({
        id: `project-${project.id}`,
        label: `${ja ? 'プロジェクト' : 'Project'}: ${project.name}`,
        hint: '',
        run: () => {
          setUi({ scope: { kind: 'project', projectId: project.id }, view: 'kanban' });
          onClose();
        },
      });
    }
    for (const task of data.tasks.slice(0, 200)) {
      list.push({
        id: `task-${task.id}`,
        label: `${ja ? 'タスク' : 'Task'}: ${task.title}`,
        hint: '',
        run: () => {
          setUi({ scope: { kind: 'project', projectId: task.projectId }, selectedTaskId: task.id });
          onClose();
        },
      });
    }
    list.push({
      id: 'shortcuts',
      label: ja ? 'キーボードショートカットを表示' : 'Show keyboard shortcuts',
      hint: '?',
      run: () => { onClose(); onShowShortcuts(); },
    });
    return list;
  }, [data, ja, lang, onClose, onNewTask, onShowHelp, onShowShortcuts, setUi]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hits = q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
    return hits.slice(0, 12);
  }, [commands, query]);

  useEffect(() => { setIndex(0); }, [query]);

  // 十字キーで選択が画面外に出たら、見える位置まで自動スクロールする
  useEffect(() => {
    const item = listRef.current?.children[index] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [index]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      filtered[index]?.run();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div className="dialog-backdrop palette-backdrop" onClick={onClose}>
      <div
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label={ja ? 'コマンドパレット' : 'Command palette'}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="palette-input"
          placeholder={ja ? 'コマンドやタスクを検索…' : 'Search commands and tasks…'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="palette-list" role="listbox" ref={listRef}>
          {filtered.length === 0 && (
            <div className="palette-empty">{ja ? '一致するコマンドがありません' : 'No matching commands'}</div>
          )}
          {filtered.map((command, i) => (
            <button
              key={command.id}
              role="option"
              aria-selected={i === index}
              className={i === index ? 'palette-item active' : 'palette-item'}
              onMouseEnter={() => setIndex(i)}
              onClick={command.run}
            >
              <span>{command.label}</span>
              {command.hint && <kbd className="search-kbd">{command.hint}</kbd>}
            </button>
          ))}
        </div>
        <div className="palette-footer">
          {ja ? '↑↓ 選択 ・ Enter 実行 ・ Esc 閉じる' : '↑↓ select · Enter run · Esc close'}
        </div>
      </div>
    </div>
  );
}
