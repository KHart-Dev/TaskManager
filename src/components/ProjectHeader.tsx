import { useEffect, useState } from 'react';
import type { AppData, Id } from '../types';
import { updateProject } from '../data/store';

interface Props {
  data: AppData;
  projectId: Id;
}

/** 説明文中のURLをリンク化して表示する */
function linkify(text: string): React.ReactNode[] {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
        {part}
      </a>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** プロジェクト画面の見出し。プロジェクト名と説明（リンク付き）を表示し、その場で編集できる。 */
export default function ProjectHeader({ data, projectId }: Props) {
  const lang = data.settings.language;
  const ja = lang === 'ja';
  const project = data.projects.find((p) => p.id === projectId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setEditing(false);
  }, [projectId]);

  if (!project) return null;

  const taskCount = data.tasks.filter((task) => task.projectId === projectId).length;
  const doneCount = data.tasks.filter(
    (task) =>
      task.projectId === projectId &&
      data.statuses.some((s) => s.id === task.statusId && s.isDone),
  ).length;

  const save = () => {
    updateProject(projectId, { description: draft.trim() });
    setEditing(false);
  };

  return (
    <div className="project-header">
      <div className="project-header-top">
        <span className="project-header-dot" style={{ background: project.color }} />
        <h2 className="project-header-name">{project.name}</h2>
        <span className="muted small">
          {ja ? `タスク ${taskCount}件 ・ 完了 ${doneCount}件` : `${taskCount} tasks · ${doneCount} done`}
        </span>
      </div>
      {editing ? (
        <div className="project-header-edit">
          <textarea
            autoFocus
            rows={3}
            value={draft}
            placeholder={ja ? 'プロジェクトの説明（URLを書くとリンクになります）' : 'Project description (URLs become links)'}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
            }}
          />
          <div className="project-header-edit-actions">
            <span className="muted small">{ja ? 'Ctrl+Enterで保存' : 'Ctrl+Enter to save'}</span>
            <button onClick={() => setEditing(false)}>{ja ? 'キャンセル' : 'Cancel'}</button>
            <button className="btn-primary" onClick={save}>{ja ? '保存' : 'Save'}</button>
          </div>
        </div>
      ) : project.description ? (
        <p
          className="project-header-desc"
          title={ja ? 'クリックして編集' : 'Click to edit'}
          onClick={() => { setDraft(project.description); setEditing(true); }}
        >
          {linkify(project.description)}
        </p>
      ) : (
        <button
          className="project-header-add-desc"
          onClick={() => { setDraft(''); setEditing(true); }}
        >
          ＋ {ja ? 'プロジェクトの説明を追加' : 'Add a project description'}
        </button>
      )}
    </div>
  );
}
