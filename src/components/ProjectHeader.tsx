import { useEffect, useState } from 'react';
import type { AppData, Id } from '../types';
import { updateProject } from '../data/store';

interface Props {
  data: AppData;
  projectId: Id;
  onOpenDocument: (id: Id) => void;
}

/** 説明文・付箋メモ中のURLと [表示名](URL) 記法をリンク化して表示する */
function linkify(text: string): React.ReactNode[] {
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s]+)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  for (const match of text.matchAll(pattern)) {
    const [full, label, mdUrl, bareUrl] = match;
    const start = match.index ?? 0;
    if (start > lastIndex) {
      nodes.push(<span key={key++}>{text.slice(lastIndex, start)}</span>);
    }
    // URL直書きで末尾に付いた閉じ括弧・句読点はリンクに含めない
    const href = mdUrl ?? bareUrl.replace(/[)\]、。,.]+$/, '');
    nodes.push(
      <a
        key={key++}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={href}
        onClick={(e) => e.stopPropagation()}
      >
        {label || href}
      </a>,
    );
    lastIndex = start + full.length - ((bareUrl?.length ?? 0) - (mdUrl ? 0 : href.length));
  }
  if (lastIndex < text.length) {
    nodes.push(<span key={key++}>{text.slice(lastIndex)}</span>);
  }
  return nodes;
}

/** ドキュメント本文から付箋表示用の抜粋を作る */
function excerpt(body: string): string {
  const plain = body
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*`\-_\[\]()!|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
}

/** プロジェクト画面の見出し。プロジェクト名と説明（リンク付き）を表示し、その場で編集できる。 */
export default function ProjectHeader({ data, projectId, onOpenDocument }: Props) {
  const lang = data.settings.language;
  const ja = lang === 'ja';
  const project = data.projects.find((p) => p.id === projectId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [showDocPicker, setShowDocPicker] = useState(false);

  useEffect(() => {
    setEditing(false);
    setNoteDraft(null);
    setShowDocPicker(false);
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
            placeholder={ja ? 'プロジェクトの説明（URL、または [表示名](URL) でリンクになります）' : 'Project description (URLs or [label](URL) become links)'}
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

      <div className="sticky-notes">
        {(project.notes ?? []).map((note, i) => (
          <div
            key={note.id}
            className="sticky-note"
            style={{ animationDelay: `${i * 70}ms`, rotate: `${(i % 3 - 1) * 1.2}deg` }}
          >
            <button
              className="sticky-note-delete"
              aria-label={ja ? 'メモを削除' : 'Delete note'}
              title={ja ? 'メモを削除' : 'Delete note'}
              onClick={() =>
                updateProject(projectId, {
                  notes: (project.notes ?? []).filter((n) => n.id !== note.id),
                })
              }
            >
              ✕
            </button>
            {note.documentId ? (
              (() => {
                const doc = data.documents.find((d) => d.id === note.documentId);
                if (!doc) return <p>{ja ? '（削除されたドキュメント）' : '(Deleted document)'}</p>;
                return (
                  <>
                    <button className="sticky-note-doc-title" onClick={() => onOpenDocument(doc.id)}>
                      💡 {doc.title}
                    </button>
                    <p>{linkify(excerpt(doc.body))}</p>
                    <span className="sticky-note-source">{ja ? '情報・アイデアハブ' : 'Idea Hub'}</span>
                  </>
                );
              })()
            ) : (
              <p>{linkify(note.text)}</p>
            )}
          </div>
        ))}
        {noteDraft === null && !showDocPicker ? (
          <>
            <button className="sticky-note-add" onClick={() => setNoteDraft('')}>
              ＋ {ja ? 'メモを貼る' : 'Add a note'}
            </button>
            <button className="sticky-note-add" onClick={() => setShowDocPicker(true)}>
              💡 {ja ? 'アイデアハブから貼る' : 'Pin from Idea Hub'}
            </button>
          </>
        ) : showDocPicker ? (
          <div className="sticky-note sticky-note-picker">
            <p className="sticky-note-picker-title">{ja ? '貼るドキュメントを選ぶ' : 'Choose a document'}</p>
            <div className="sticky-note-picker-list">
              {data.documents.length === 0 && (
                <span className="muted small">{ja ? 'ドキュメントがまだありません' : 'No documents yet'}</span>
              )}
              {data.documents.map((doc) => {
                const pinned = (project.notes ?? []).some((n) => n.documentId === doc.id);
                return (
                  <button
                    key={doc.id}
                    disabled={pinned}
                    onClick={() => {
                      updateProject(projectId, {
                        notes: [
                          ...(project.notes ?? []),
                          { id: `note-${Date.now()}`, text: '', createdAt: new Date().toISOString(), documentId: doc.id },
                        ],
                      });
                      setShowDocPicker(false);
                    }}
                  >
                    {doc.title}{pinned ? (ja ? '（貼付済み）' : ' (pinned)') : ''}
                  </button>
                );
              })}
            </div>
            <div className="sticky-note-actions">
              <button onClick={() => setShowDocPicker(false)}>{ja ? '閉じる' : 'Close'}</button>
            </div>
          </div>
        ) : (
          <div className="sticky-note sticky-note-editing">
            <textarea
              autoFocus
              rows={3}
              value={noteDraft ?? ''}
              placeholder={ja ? 'メモ（URL、または [表示名](URL) でリンクになります）' : 'Note (URLs or [label](URL) become links)'}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNoteDraft(null);
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && (noteDraft ?? '').trim()) {
                  updateProject(projectId, {
                    notes: [
                      ...(project.notes ?? []),
                      { id: `note-${Date.now()}`, text: (noteDraft ?? '').trim(), createdAt: new Date().toISOString() },
                    ],
                  });
                  setNoteDraft(null);
                }
              }}
            />
            <div className="sticky-note-actions">
              <button onClick={() => setNoteDraft(null)}>{ja ? 'キャンセル' : 'Cancel'}</button>
              <button
                className="btn-primary"
                disabled={!(noteDraft ?? '').trim()}
                onClick={() => {
                  updateProject(projectId, {
                    notes: [
                      ...(project.notes ?? []),
                      { id: `note-${Date.now()}`, text: (noteDraft ?? '').trim(), createdAt: new Date().toISOString() },
                    ],
                  });
                  setNoteDraft(null);
                }}
              >
                {ja ? '貼る' : 'Pin'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
