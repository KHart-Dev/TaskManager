import { useState } from 'react';
import type { AppData, Id } from '../types';
import type { Scope, UiState, ViewKey } from '../uiState';
import { t } from '../i18n';
import { createProject, deleteProject, updateProject } from '../data/store';

interface Props {
  data: AppData;
  ui: UiState;
  setUi: (patch: Partial<UiState>) => void;
}

const PROJECT_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#6b7280'];

export default function Sidebar({ data, ui, setUi }: Props) {
  const lang = data.settings.language;
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<Id | null>(null);
  const [editName, setEditName] = useState('');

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

  return (
    <nav className="sidebar">
      <div className="sidebar-title">TaskManager</div>
      <button
        className={isScope('home') && ui.view === 'dashboard' ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'home' }, 'dashboard')}
      >
        {t(lang, 'home')}
      </button>
      <button
        className={isScope('myTasks') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'myTasks' }, 'table')}
      >
        {t(lang, 'myTasks')}
      </button>
      <button
        className={isScope('inbox') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'inbox' }, 'table')}
      >
        {t(lang, 'inbox')}
      </button>
      <button
        className={ui.view === 'calendar' && isScope('all') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'all' }, 'calendar')}
      >
        {t(lang, 'calendar')}
      </button>
      <button
        className={ui.view === 'gantt' && isScope('all') ? 'nav-item active' : 'nav-item'}
        onClick={() => go({ kind: 'all' }, 'gantt')}
      >
        {t(lang, 'timeline')}
      </button>
      <button
        className={ui.view === 'docs' ? 'nav-item active' : 'nav-item'}
        onClick={() => setUi({ view: 'docs', selectedTaskId: null })}
      >
        {t(lang, 'docsHub')}
      </button>

      {favorites.length > 0 && (
        <>
          <div className="sidebar-section">{t(lang, 'favorites')}</div>
          {favorites.map((p) => (
            <button
              key={p.id}
              className={isScope('project', p.id) ? 'nav-item active' : 'nav-item'}
              onClick={() => go({ kind: 'project', projectId: p.id }, 'kanban')}
            >
              <span className="color-dot" style={{ background: p.color }} />
              {p.name} ★
            </button>
          ))}
        </>
      )}

      <div className="sidebar-section">{t(lang, 'projects')}</div>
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
                {p.favorite ? '★' : '☆'}
              </button>
              <button
                className="icon-btn danger"
                title={t(lang, 'delete')}
                onClick={() => {
                  if (window.confirm(`「${p.name}」を削除しますか？タスクも削除されます。`)) {
                    deleteProject(p.id);
                    setEditingId(null);
                    go({ kind: 'home' }, 'dashboard');
                  }
                }}
              >
                ✕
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
                {p.favorite ? ' ★' : ''}
              </button>
              <button
                className="icon-btn"
                title={t(lang, 'editProject')}
                onClick={() => {
                  setEditingId(p.id);
                  setEditName(p.name);
                }}
              >
                ✎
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

      <div className="sidebar-spacer" />
      <button
        className={ui.view === 'settings' ? 'nav-item active' : 'nav-item'}
        onClick={() => setUi({ view: 'settings', selectedTaskId: null })}
      >
        {t(lang, 'settings')}
      </button>
    </nav>
  );
}
