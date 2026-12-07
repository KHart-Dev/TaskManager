import { useState } from 'react';
import type { AppData, Id } from '../types';
import type { Scope, UiState, ViewKey } from '../uiState';
import { t, tf } from '../i18n';
import {
  createProject,
  createSavedView,
  deleteProject,
  deleteSavedView,
  renameSavedView,
  updateProject,
} from '../data/store';
import type { Priority, SavedView } from '../types';
import Icon from './Icon';
import { useSyncState } from '../data/sync';

interface Props {
  data: AppData;
  ui: UiState;
  setUi: (patch: Partial<UiState>) => void;
}

const PROJECT_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#6b7280'];

export default function Sidebar({ data, ui, setUi }: Props) {
  const lang = data.settings.language;
  const sync = useSyncState();
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<Id | null>(null);
  const [editName, setEditName] = useState('');
  const [savedViewName, setSavedViewName] = useState('');
  const [editingViewId, setEditingViewId] = useState<Id | null>(null);
  const [editViewName, setEditViewName] = useState('');

  const go = (scope: Scope, view: ViewKey) =>
    setUi({ scope, view, selectedTaskId: null });

  const isScope = (kind: Scope['kind'], projectId?: Id) =>
    ui.scope.kind === kind &&
    (kind !== 'project' ||
      (ui.scope.kind === 'project' && ui.scope.projectId === projectId));

  const projects = [...data.projects].sort((a, b) => a.sortOrder - b.sortOrder);
  const favorites = projects.filter((p) => p.favorite);

  const addProject = () => {
    const name = newName.trim();
    if (!name) return;
    const color = PROJECT_COLORS[data.projects.length % PROJECT_COLORS.length];
    const id = createProject(name, color);
    setNewName('');
    go({ kind: 'project', projectId: id }, 'kanban');
  };


  const savedViews = [...data.savedViews].sort((a, b) => a.sortOrder - b.sortOrder);

  const saveCurrentView = () => {
    const name = savedViewName.trim();
    if (!name) return;
    createSavedView({
      name,
      scopeKind: ui.scope.kind,
      projectId: ui.scope.kind === 'project' ? ui.scope.projectId : null,
      view: ui.view,
      filterStatusId: ui.filterStatusId,
      filterPriority: (ui.filterPriority as Priority | null) ?? null,
      filterTagId: ui.filterTagId,
      dueFrom: ui.dueFrom,
      dueTo: ui.dueTo,
      sortKey: ui.sortKey,
    });
    setSavedViewName('');
  };

  const applySavedView = (v: SavedView) => {
    const scope: Scope =
      v.scopeKind === 'project' && v.projectId &&
      data.projects.some((p) => p.id === v.projectId)
        ? { kind: 'project', projectId: v.projectId }
        : v.scopeKind === 'project'
          ? { kind: 'all' }
          : { kind: v.scopeKind };
    setUi({
      scope,
      view: v.view as ViewKey,
      selectedTaskId: null,
      filterStatusId: v.filterStatusId,
      filterPriority: v.filterPriority,
      filterTagId: v.filterTagId,
      dueFrom: v.dueFrom,
      dueTo: v.dueTo,
      sortKey: v.sortKey,
    });
  };

  return (
    <nav className="sidebar">
      <div className="sidebar-title">Lattice</div>
      <button
        className={isScope('home') && ui.view === 'dashboard' ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'home' }, 'dashboard')}
      >
        <Icon name="home" />{t(lang, 'home')}
      </button>
      <button
        className={isScope('myTasks') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'myTasks' }, 'table')}
      >
        <Icon name="assignment_turned_in" />{t(lang, 'myTasks')}
      </button>
      <button
        className={isScope('inbox') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'inbox' }, 'table')}
      >
        <Icon name="inbox" />{t(lang, 'inbox')}
      </button>
      <button
        className={ui.view === 'calendar' && isScope('all') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'all' }, 'calendar')}
      >
        <Icon name="calendar_month" />{t(lang, 'calendar')}
      </button>
      <button
        className={ui.view === 'gantt' && isScope('all') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'all' }, 'gantt')}
      >
        <Icon name="timeline" />{t(lang, 'timeline')}
      </button>
      <button
        className={ui.view === 'docs' ? 'nav-item active' : 'nav-item'}
        onClick={() => setUi({ view: 'docs', selectedTaskId: null })}
      >
        <Icon name="lightbulb" />{t(lang, 'docsHub')}
      </button>

      {favorites.length > 0 && (
        <>
          <div className="sidebar-section"><Icon name="star" size={14} />{t(lang, 'favorites')}</div>
          {favorites.map((p) => (
            <button
              key={p.id}
              className={isScope('project', p.id) ? 'nav-item active' : 'nav-item'}
              onClick={() => go({ kind: 'project', projectId: p.id }, 'kanban')}
            >
              <span className="color-dot" style={{ background: p.color }} />
              {p.name}<Icon name="star" size={14} />
            </button>
          ))}
        </>
      )}

      <div className="sidebar-section"><Icon name="folder" size={14} />{t(lang, 'projects')}</div>
      {projects.map((p) => (
        <div key={p.id} className="project-row">
          {editingId === p.id ? (
            <>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && editName.trim()) {
                    updateProject(p.id, { name: editName.trim() });
                    setEditingId(null);
                  }
                }}
                autoFocus
              />
              <input
                type="color"
                value={p.color}
                onChange={(e) => updateProject(p.id, { color: e.target.value })}
                title={t(lang, 'color')}
              />
              <button
                className="icon-btn"
                title={t(lang, 'favorite')}
                onClick={() => updateProject(p.id, { favorite: !p.favorite })}
              >
                <Icon name={p.favorite ? 'star' : 'star_border'} />
              </button>
              <button
                className="icon-btn danger"
                title={t(lang, 'delete')}
                onClick={() => {
                  if (window.confirm(tf(lang, 'confirmDeleteProject', { name: p.name }))) {
                    deleteProject(p.id);
                    setEditingId(null);
                    go({ kind: 'home' }, 'dashboard');
                  }
                }}
              >
                <Icon name="close" />
              </button>
              <button className="icon-btn" onClick={() => setEditingId(null)}>
                {t(lang, 'close')}
              </button>
            </>
          ) : (
            <>
              <button
                className={isScope('project', p.id) ? 'nav-item active grow' : 'nav-item grow'}
                onClick={() => go({ kind: 'project', projectId: p.id }, 'kanban')}
              >
                <span className="color-dot" style={{ background: p.color }} />
                {p.name}
                {p.favorite ? <Icon name="star" size={14} /> : null}
              </button>
              <button
                className="icon-btn"
                title={t(lang, 'editProject')}
                onClick={() => {
                  setEditingId(p.id);
                  setEditName(p.name);
                }}
              >
                <Icon name="edit" size={16} />
              </button>
            </>
          )}
        </div>
      ))}
      <div className="new-project">
        <input
          value={newName}
          placeholder={t(lang, 'newProject')}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addProject();
          }}
        />
        <button onClick={addProject}>{t(lang, 'create')}</button>
      </div>


      <div className="sidebar-section"><Icon name="bookmark" size={14} />{t(lang, 'savedViews')}</div>
      {savedViews.map((v) => (
        <div key={v.id} className="project-row">
          {editingViewId === v.id ? (
            <>
              <input
                value={editViewName}
                onChange={(e) => setEditViewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && editViewName.trim()) {
                    renameSavedView(v.id, editViewName);
                    setEditingViewId(null);
                  }
                }}
                autoFocus
              />
              <button
                className="icon-btn danger"
                title={t(lang, 'delete')}
                onClick={() => {
                  if (window.confirm(tf(lang, 'confirmDeleteNamed', { name: v.name }))) {
                    deleteSavedView(v.id);
                    setEditingViewId(null);
                  }
                }}
              >
                <Icon name="close" />
              </button>
              <button className="icon-btn" onClick={() => setEditingViewId(null)}>
                {t(lang, 'close')}
              </button>
            </>
          ) : (
            <>
              <button className="nav-item grow" onClick={() => applySavedView(v)}>
                <Icon name="bookmark" size={16} />
                {v.name}
              </button>
              <button
                className="icon-btn"
                title={t(lang, 'rename')}
                onClick={() => {
                  setEditingViewId(v.id);
                  setEditViewName(v.name);
                }}
              >
                <Icon name="edit" size={16} />
              </button>
            </>
          )}
        </div>
      ))}
      <div className="new-project">
        <input
          value={savedViewName}
          placeholder={t(lang, 'savedViewName')}
          onChange={(e) => setSavedViewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') saveCurrentView();
          }}
        />
        <button onClick={saveCurrentView} title={t(lang, 'saveCurrentView')}>
          {t(lang, 'save')}
        </button>
      </div>

      <div className="sidebar-spacer" />
      <button
        className="nav-item account-nav"
        onClick={() => setUi({ view: 'settings', selectedTaskId: null })}
        title={sync.email ?? t(lang, 'account')}
      >
        <Icon name="account_circle" size={22} />
        <span className="account-nav-label">
          {sync.email ?? (lang === 'ja' ? 'アカウント' : 'Account')}
        </span>
      </button>
      <button
        className={ui.view === 'settings' ? 'nav-item active' : 'nav-item'}
        onClick={() => setUi({ view: 'settings', selectedTaskId: null })}
      >
        <Icon name="settings" />{t(lang, 'settings')}
      </button>
    </nav>
  );
}
