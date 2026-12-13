import { useCallback, useEffect, useMemo, useState } from 'react';
import { getData, useData, useSaveError } from './data/store';
import { useReminderNotifications } from './data/notifications';
import { applyFilterSort, projectName, scopedTasks, statusName } from './data/selectors';
import type { UiState } from './uiState';
import { t } from './i18n';
import Sidebar from './components/Sidebar';
import SidebarFrame, { clampSidebarWidth } from './components/SidebarFrame';
import Toolbar from './components/Toolbar';
import DetailPanel from './components/DetailPanel';
import DetailPanelFrame from './components/DetailPanelFrame';
import ShortcutHelp from './components/ShortcutHelp';
import HelpDialog from './components/HelpDialog';
import CommandPalette from './components/CommandPalette';
import TaskAddDialog from './components/TaskAddDialog';
import ProjectHeader from './components/ProjectHeader';
import SyncConflictDialog from './components/SyncConflictDialog';
import { initializeSync, useSyncState, ACCOUNT_CHOICE_KEY } from './data/sync';
import AccountSettings from './components/AccountSettings';
import { checkForUpdateOnStartup, useUpdateState } from './data/updater';
import { tf } from './i18n';
import type { ViewKey } from './uiState';
import Dashboard from './views/Dashboard';
import Kanban from './views/Kanban';
import TreeView from './views/TreeView';
import TableView from './views/TableView';
import GanttView from './views/GanttView';
import CalendarView from './views/CalendarView';
import DocsHub from './views/DocsHub';
import SettingsView from './views/SettingsView';
import { VaultStatus } from './components/VaultSettings';

export default function App() {
  const data = useData();
  const saveError = useSaveError();
  const updateState = useUpdateState();
  const [showNotifications, setShowNotifications] = useState(false);
  const [notificationFailure, setNotificationFailure] = useState(false);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [addDialog, setAddDialog] = useState<{ projectId: string | null; statusId: string | null } | null>(null);
  const [detailWidth, setDetailWidth] = useState(() => {
    const saved = Number(localStorage.getItem('lattice.detailWidth'));
    return saved >= 280 && saved <= 800 ? saved : 340;
  });
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem('lattice.sidebarWidth'));
    return saved ? clampSidebarWidth(saved) : 220;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('lattice.sidebarCollapsed') === '1',
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sync = useSyncState();
  const [accountChoice, setAccountChoice] = useState<string | null>(() => {
    try { return localStorage.getItem(ACCOUNT_CHOICE_KEY); } catch { return 'local'; }
  });
  const [ui, setUiState] = useState<UiState>({
    scope: { kind: 'home' },
    view: 'dashboard',
    selectedTaskId: null,
    selectedDocumentId: null,
    searchQuery: '',
    filterStatusId: null,
    filterPriority: null,
    filterTagId: null,
    dueFrom: null,
    dueTo: null,
    sortKey: 'sortOrder',
  });
  const setUi = (patch: Partial<UiState>) => {
    setUiState((prev) => ({ ...prev, ...patch }));
    // モバイルのドロワーは、移動したら自動で隠す
    if (patch.scope || patch.view) setDrawerOpen(false);
  };

  const openReminderTask = useCallback((id: string | null) => {
    const snapshot = getData();
    const task = snapshot.tasks.find((item) => item.id === id);
    if (task && snapshot.projects.some((project) => project.id === task.projectId)) {
      setUiState((previous) => ({ ...previous,
        scope: { kind: 'project', projectId: task.projectId },
        selectedTaskId: task.id,
      }));
      setShowNotifications(false);
    } else {
      setShowNotifications(true);
    }
  }, []);
  const reportNotificationFailure = useCallback(() => setNotificationFailure(true), []);
  useReminderNotifications(openReminderTask, reportNotificationFailure);

  useEffect(() => {
    document.documentElement.dataset.theme = data.settings.theme;
  }, [data.settings.theme]);

  useEffect(() => {
    initializeSync();
    checkForUpdateOnStartup();
  }, []);

  useEffect(() => {
    localStorage.setItem('lattice.detailWidth', String(detailWidth));
  }, [detailWidth]);
  useEffect(() => {
    localStorage.setItem('lattice.sidebarWidth', String(sidebarWidth));
  }, [sidebarWidth]);
  useEffect(() => {
    localStorage.setItem('lattice.sidebarCollapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);


  // キーボードショートカット。入力欄にフォーカスがあるときは無効化する。
  // Esc はコンテキストメニューが開いていればそちらが先に処理する（キャプチャ段階）。
  useEffect(() => {
    const viewKeys: ViewKey[] = ['dashboard', 'kanban', 'tree', 'table', 'gantt', 'calendar'];
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setShowPalette((visible) => !visible);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const editing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target?.isContentEditable ?? false);
      if (event.key === 'Escape') {
        if (showShortcutHelp) {
          setShowShortcutHelp(false);
        } else if (!editing) {
          setUiState((prev) => ({ ...prev, selectedTaskId: null }));
        }
        return;
      }
      if (editing) return;
      if (event.key === 'n') {
        event.preventDefault();
        setAddDialog({ projectId: null, statusId: null });
      } else if (event.key === '/') {
        const input = document.getElementById('global-search-input') as HTMLInputElement | null;
        if (input) {
          event.preventDefault();
          input.focus();
          input.select();
        }
      } else if (event.key >= '1' && event.key <= '6') {
        setUiState((prev) => ({ ...prev, view: viewKeys[Number(event.key) - 1] }));
      } else if (event.key === '?') {
        setShowHelp((visible) => !visible);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showShortcutHelp]);

  const lang = data.settings.language;
  const currentProjectId =
    ui.scope.kind === 'project' ? ui.scope.projectId : null;

  // 全ビューが同一データ（useData）から絞り込む。ビューごとの個別データは持たない。
  const visibleTasks = useMemo(
    () => applyFilterSort(data, scopedTasks(data, ui.scope), ui),
    [data, ui],
  );

  const searchResults = useMemo(() => {
    const q = ui.searchQuery.trim().toLowerCase();
    if (!q) return { tasks: [], documents: [] };
    return {
      tasks: data.tasks.filter(
        (x) =>
          x.title.toLowerCase().includes(q) ||
          x.description.toLowerCase().includes(q),
      ),
      documents: data.documents.filter(
        (d) =>
          d.title.toLowerCase().includes(q) || d.body.toLowerCase().includes(q),
      ),
    };
  }, [data, ui.searchQuery]);

  const selectTask = (id: string | null) => setUi({ selectedTaskId: id });

  const renderView = () => {
    switch (ui.view) {
      case 'kanban':
        return (
          <Kanban
            data={data}
            projectId={currentProjectId ?? data.projects[0]?.id ?? null}
            tasks={
              currentProjectId
                ? visibleTasks
                : data.tasks.filter((x) => x.projectId === data.projects[0]?.id)
            }
            onSelectTask={selectTask}
            onAddTask={(statusId) =>
              setAddDialog({ projectId: currentProjectId ?? data.projects[0]?.id ?? null, statusId })
            }
          />
        );
      case 'tree':
        return (
          <TreeView
            data={data}
            projectId={currentProjectId ?? data.projects[0]?.id ?? null}
            tasks={
              currentProjectId
                ? visibleTasks
                : data.tasks.filter((x) => x.projectId === data.projects[0]?.id)
            }
            onSelectTask={selectTask}
            onAddTask={() => setAddDialog({ projectId: currentProjectId, statusId: null })}
          />
        );
      case 'table':
        return <TableView data={data} tasks={visibleTasks} onSelectTask={selectTask} />;
      case 'gantt':
        return (
          <GanttView
            data={data}
            projectId={currentProjectId}
            tasks={visibleTasks}
            onSelectTask={selectTask}
          />
        );
      case 'calendar':
        return <CalendarView data={data} tasks={visibleTasks} onSelectTask={selectTask} />;
      case 'docs':
        return <DocsHub data={data} onSelectTask={selectTask} selectedDocId={ui.selectedDocumentId} onSelectDoc={(id) => setUi({ selectedDocumentId: id })} />;
      case 'settings':
        return <SettingsView data={data} />;
      case 'search':
        return (
          <div className="view">
            <h3>
              {t(lang, 'searchResults')}: 「{ui.searchQuery}」
            </h3>
            {searchResults.tasks.length === 0 && searchResults.documents.length === 0 && (
              <div className="muted">{t(lang, 'noResults')}</div>
            )}
            {searchResults.tasks.map((task) => (
              <button
                key={task.id}
                className="link-btn block"
                onClick={() => selectTask(task.id)}
              >
                {task.title}
                <span className="muted">
                  {' '}
                  [{projectName(data, task.projectId)} / {statusName(data, task.statusId)}]
                </span>
              </button>
            ))}
            {searchResults.documents.map((doc) => (
              <button
                key={doc.id}
                className="link-btn block"
                onClick={() => setUi({ view: 'docs' })}
              >
                {doc.title}
                <span className="muted"> [{t(lang, 'docsHub')}]</span>
              </button>
            ))}
          </div>
        );
      case 'dashboard':
      default:
        return (
          <Dashboard
            data={data}
            onSelectTask={selectTask}
            onOpenProject={(id) =>
              setUi({ scope: { kind: 'project', projectId: id }, view: 'kanban' })
            }
          />
        );
    }
  };

  return (
    <div className="app">
      <SidebarFrame
        width={sidebarWidth}
        collapsed={sidebarCollapsed}
        drawerOpen={drawerOpen}
        onResize={setSidebarWidth}
        onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
        onCloseDrawer={() => setDrawerOpen(false)}
      >
        <Sidebar data={data} ui={ui} setUi={setUi} />
      </SidebarFrame>
      <div className="main-column">
        <Toolbar data={data} ui={ui} setUi={setUi} showNotifications={showNotifications}
          onToggleNotifications={() => setShowNotifications((visible) => !visible)}
          onOpenReminder={openReminderTask} notificationFailure={notificationFailure}
          onToggleSidebar={() => setDrawerOpen((v) => !v)} onOpenHelp={() => setShowHelp(true)} />
        <VaultStatus lang={lang} onOpen={() => setUi({ view: 'settings', selectedTaskId: null })} />
        {saveError && (
          <p className="error-box" role="alert">
            {t(lang, 'saveErrorBanner')}
          </p>
        )}
        {updateState.phase === 'available' && (
          <p className="update-banner" role="status">
            {tf(lang, 'updateBanner', { version: updateState.version })}
          </p>
        )}
        <main className="main-area">
          {currentProjectId && ['kanban', 'tree', 'table', 'gantt', 'calendar'].includes(ui.view) && (
            <ProjectHeader data={data} projectId={currentProjectId} onOpenDocument={(id) => setUi({ view: 'docs', selectedDocumentId: id })} />
          )}
          {renderView()}
        </main>
      </div>
      {!accountChoice && !sync.email && (
        <div className="welcome-overlay" role="dialog" aria-modal="true" aria-label={lang === 'ja' ? 'アカウント認証' : 'Account sign-in'}>
          <div className="welcome-card">
            <h2>Lattice へようこそ</h2>
            <p className="muted">
              {lang === 'ja'
                ? 'アカウントを作成・ログインすると、Windows版・ブラウザ版・スマートフォン間でデータを同期できます。アカウントなしでも、この端末内だけでそのまま使えます。'
                : 'Sign in to sync across devices, or continue locally without an account.'}
            </p>
            <AccountSettings lang={lang} />
            <button
              className="welcome-skip"
              onClick={() => {
                try { localStorage.setItem(ACCOUNT_CHOICE_KEY, 'local'); } catch { /* noop */ }
                setAccountChoice('local');
              }}
            >
              {lang === 'ja' ? 'アカウントなしで使う（この端末内のみ）' : 'Continue without an account'}
            </button>
            <p className="muted small">
              {lang === 'ja'
                ? 'あとから左下のアカウントアイコンでいつでも設定できます。'
                : 'You can set up an account anytime from the account icon.'}
            </p>
          </div>
        </div>
      )}
      <SyncConflictDialog lang={lang} />
      {showPalette && (
        <CommandPalette
          data={data}
          setUi={setUi}
          onClose={() => setShowPalette(false)}
          onShowShortcuts={() => setShowShortcutHelp(true)}
          onNewTask={() => setAddDialog({ projectId: currentProjectId, statusId: null })}
          onShowHelp={() => setShowHelp(true)}
        />
      )}
      {addDialog && (
        <TaskAddDialog
          data={data}
          initialProjectId={addDialog.projectId ?? currentProjectId}
          initialStatusId={addDialog.statusId}
          onClose={() => setAddDialog(null)}
          onCreated={(taskId, projectId) =>
            setUi({ scope: { kind: 'project', projectId }, selectedTaskId: taskId })
          }
        />
      )}
      {showHelp && <HelpDialog lang={lang} onClose={() => setShowHelp(false)} />}
      {showShortcutHelp && (
        <ShortcutHelp lang={lang} onClose={() => setShowShortcutHelp(false)} />
      )}
      {ui.selectedTaskId && (
        <DetailPanelFrame lang={lang} preferredWidth={detailWidth} onResize={setDetailWidth}>
          <DetailPanel
            data={data}
            taskId={ui.selectedTaskId}
            onClose={() => selectTask(null)}
            onSelectTask={selectTask}
            onOpenDoc={() => setUi({ view: 'docs' })}
          />
        </DetailPanelFrame>
      )}
    </div>
  );
}
