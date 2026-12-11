import { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import type { AppData, DocumentFormat, Id } from '../types';
import { t, tf } from '../i18n';
import {
  createDocument,
  createFolder,
  deleteDocument,
  deleteFolder,
  linkDocTask,
  unlinkDocTask,
  updateDocument,
  updateProject,
} from '../data/store';
import { markdownToHtml } from '../markdown';
import { exportToVault, importFromVault } from '../obsidian';

interface Props {
  data: AppData;
  onSelectTask: (id: Id) => void;
  selectedDocId: Id | null;
  onSelectDoc: (id: Id | null) => void;
}

export default function DocsHub({ data, onSelectTask, selectedDocId, onSelectDoc }: Props) {
  const lang = data.settings.language;
  const setSelectedDocId = onSelectDoc;
  const [newFolderName, setNewFolderName] = useState('');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocFormat, setNewDocFormat] = useState<DocumentFormat>('markdown');
  const [newDocFolderId, setNewDocFolderId] = useState<string>('');
  const [mode, setMode] = useState<'edit' | 'preview' | 'split'>('split');
  const [linkTaskId, setLinkTaskId] = useState('');
  const [linkProjectId, setLinkProjectId] = useState('');
  const [linkTaskQuery, setLinkTaskQuery] = useState('');

  const doc = data.documents.find((d) => d.id === selectedDocId) ?? null;

  // ドキュメントを開いたら、フォルダ名と同名のプロジェクトがあれば
  // 関連タスクの候補をそのプロジェクトに絞った状態から始める。
  useEffect(() => {
    const folder = data.folders.find((f) => f.id === doc?.folderId);
    const project = folder
      ? data.projects.find((p) => p.name === folder.name)
      : undefined;
    setLinkProjectId(project?.id ?? '');
    setLinkTaskId('');
    setLinkTaskQuery('');
    // ドキュメント切替時のみ初期化する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDocId]);

  const previewHtml = useMemo(() => {
    if (!doc) return '';
    const raw = doc.format === 'markdown' ? markdownToHtml(doc.body) : doc.body;
    // Markdown変換結果・HTML本文のどちらも必ずDOMPurifyでサニタイズする。
    return DOMPurify.sanitize(raw);
  }, [doc]);

  const folders = [...data.folders].sort((a, b) => a.sortOrder - b.sortOrder);
  const docsIn = (folderId: Id | null) =>
    data.documents.filter((d) => d.folderId === folderId);

  const docButton = (id: Id, title: string, format: DocumentFormat) => (
    <button
      key={id}
      className={selectedDocId === id ? 'nav-item active block' : 'nav-item block'}
      onClick={() => setSelectedDocId(id)}
    >
      {title}
      <span className="muted small"> [{format === 'markdown' ? 'MD' : 'HTML'}]</span>
    </button>
  );

  const links = doc ? data.docTaskLinks.filter((l) => l.documentId === doc.id) : [];
  const linkedTaskIds = new Set(links.map((l) => l.taskId));
  const linkCandidates = data.tasks.filter(
    (x) =>
      !linkedTaskIds.has(x.id) &&
      (!linkProjectId || x.projectId === linkProjectId) &&
      (!linkTaskQuery.trim() ||
        x.title.toLowerCase().includes(linkTaskQuery.trim().toLowerCase())),
  );

  return (
    <div className="view docs-hub">
      <div className="docs-list">
        <div className="inline-form obsidian-actions">
          <button
            title={lang === 'ja' ? 'Obsidian VaultフォルダへMarkdownで書き出す' : 'Export to an Obsidian vault folder'}
            onClick={async () => {
              try {
                const result = await exportToVault(data);
                window.alert(
                  result === 'folder'
                    ? (lang === 'ja' ? 'Vaultの Lattice フォルダへ書き出しました' : 'Exported to the Lattice folder in your vault')
                    : (lang === 'ja' ? 'Markdownファイルをダウンロードしました' : 'Downloaded a Markdown file'),
                );
              } catch {
                // フォルダ選択のキャンセルなどは何もしない
              }
            }}
          >
            📤 {lang === 'ja' ? 'Obsidianへ書き出し' : 'Export to Obsidian'}
          </button>
          <label className="obsidian-import">
            📥 {lang === 'ja' ? 'Obsidianから取り込み' : 'Import from Obsidian'}
            <input
              type="file"
              accept=".md"
              multiple
              hidden
              onChange={async (e) => {
                if (!e.target.files || e.target.files.length === 0) return;
                const result = await importFromVault(data, e.target.files);
                window.alert(
                  lang === 'ja'
                    ? `取り込み完了：新規 ${result.created}件、更新 ${result.updated}件`
                    : `Imported: ${result.created} created, ${result.updated} updated`,
                );
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <div className="inline-form">
          <input
            value={newFolderName}
            placeholder={t(lang, 'newFolder')}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newFolderName.trim()) {
                createFolder(newFolderName.trim());
                setNewFolderName('');
              }
            }}
          />
        </div>
        {folders.map((folder) => (
          <div key={folder.id} className="docs-folder">
            <div className="inline-row">
              <strong>{folder.name}</strong>
              <button
                className="icon-btn danger"
                title={t(lang, 'delete')}
                onClick={() => {
                  if (window.confirm(tf(lang, 'confirmDeleteFolder', { name: folder.name }))) {
                    deleteFolder(folder.id);
                  }
                }}
              >
                ✕
              </button>
            </div>
            {docsIn(folder.id).map((d) => docButton(d.id, d.title, d.format))}
          </div>
        ))}
        <div className="docs-folder">
          <strong>{t(lang, 'uncategorized')}</strong>
          {docsIn(null).map((d) => docButton(d.id, d.title, d.format))}
        </div>

        <div className="new-doc">
          <input
            value={newDocTitle}
            placeholder={t(lang, 'newDocumentName')}
            onChange={(e) => setNewDocTitle(e.target.value)}
          />
          <select
            value={newDocFormat}
            onChange={(e) => setNewDocFormat(e.target.value as DocumentFormat)}
          >
            <option value="markdown">Markdown</option>
            <option value="html">HTML</option>
          </select>
          <select value={newDocFolderId} onChange={(e) => setNewDocFolderId(e.target.value)}>
            <option value="">{t(lang, 'uncategorized')}</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button
            disabled={!newDocTitle.trim()}
            onClick={() => {
              const id = createDocument(
                newDocFolderId || null,
                newDocTitle.trim(),
                newDocFormat,
              );
              setNewDocTitle('');
              setSelectedDocId(id);
            }}
          >
            {t(lang, 'create')}
          </button>
        </div>
      </div>

      <div className="docs-editor">
        {!doc ? (
          <div className="muted">
            {t(lang, 'selectOrCreateDocument')}
          </div>
        ) : (
          <>
            <div className="inline-form">
              <input
                value={doc.title}
                onChange={(e) => updateDocument(doc.id, { title: e.target.value })}
              />
              <select
                value={doc.format}
                onChange={(e) =>
                  updateDocument(doc.id, { format: e.target.value as DocumentFormat })
                }
              >
                <option value="markdown">Markdown</option>
                <option value="html">HTML</option>
              </select>
              <select
                value={doc.folderId ?? ''}
                onChange={(e) => updateDocument(doc.id, { folderId: e.target.value || null })}
              >
                <option value="">{t(lang, 'uncategorized')}</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <select
                value=""
                title={lang === 'ja' ? 'プロジェクトの見出しに付箋として貼る' : 'Pin to a project header'}
                onChange={(e) => {
                  const project = data.projects.find((pr) => pr.id === e.target.value);
                  if (!project) return;
                  if ((project.notes ?? []).some((n) => n.documentId === doc.id)) {
                    window.alert(lang === 'ja' ? 'すでに貼られています' : 'Already pinned');
                    return;
                  }
                  updateProject(project.id, {
                    notes: [
                      ...(project.notes ?? []),
                      { id: `note-${Date.now()}`, text: '', createdAt: new Date().toISOString(), documentId: doc.id },
                    ],
                  });
                  window.alert(lang === 'ja' ? `「${project.name}」に付箋として貼りました` : `Pinned to ${project.name}`);
                }}
              >
                <option value="">{lang === 'ja' ? '📌 プロジェクトに貼る' : '📌 Pin to project'}</option>
                {data.projects.map((pr) => (
                  <option key={pr.id} value={pr.id}>{pr.name}</option>
                ))}
              </select>
              <div className="view-tabs">
                <button className={mode === 'edit' ? 'tab active' : 'tab'} onClick={() => setMode('edit')}>
                  {t(lang, 'edit')}
                </button>
                <button className={mode === 'split' ? 'tab active' : 'tab'} onClick={() => setMode('split')}>
                  {t(lang, 'splitView')}
                </button>
                <button className={mode === 'preview' ? 'tab active' : 'tab'} onClick={() => setMode('preview')}>
                  {t(lang, 'preview')}
                </button>
              </div>
              <button
                className="danger-btn"
                onClick={() => {
                  if (window.confirm(tf(lang, 'confirmDeleteNamed', { name: doc.title }))) {
                    deleteDocument(doc.id);
                    setSelectedDocId(null);
                  }
                }}
              >
                {t(lang, 'delete')}
              </button>
            </div>
            <div className={mode === 'split' ? 'docs-split' : 'docs-single'}>
              {mode !== 'preview' && (
                <textarea
                  className="docs-textarea"
                  value={doc.body}
                  placeholder={
                    doc.format === 'markdown'
                      ? t(lang, 'markdownPlaceholder')
                      : t(lang, 'htmlPlaceholder')
                  }
                  onChange={(e) => updateDocument(doc.id, { body: e.target.value })}
                />
              )}
              {mode !== 'edit' && (
                <div
                  className="docs-preview"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              )}
            </div>
            <div className="detail-section">
              <strong>{t(lang, 'relatedTasks')}</strong>
              {links.map((l) => {
                const task = data.tasks.find((x) => x.id === l.taskId);
                return (
                  <div key={l.id} className="inline-row">
                    <button className="link-btn" onClick={() => onSelectTask(l.taskId)}>
                      {task?.title ?? t(lang, 'deletedItem')}
                    </button>
                    <button className="icon-btn" onClick={() => unlinkDocTask(l.id)}>
                      ✕
                    </button>
                  </div>
                );
              })}
              <div className="inline-form">
                <select
                  value={linkProjectId}
                  aria-label={lang === 'ja' ? 'プロジェクトで絞り込み' : 'Filter by project'}
                  onChange={(e) => {
                    setLinkProjectId(e.target.value);
                    setLinkTaskId('');
                  }}
                >
                  <option value="">{t(lang, 'allProjects')}</option>
                  {data.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  value={linkTaskQuery}
                  placeholder={lang === 'ja' ? 'タスク名で検索' : 'Search tasks'}
                  onChange={(e) => {
                    setLinkTaskQuery(e.target.value);
                    setLinkTaskId('');
                  }}
                />
                <select value={linkTaskId} onChange={(e) => setLinkTaskId(e.target.value)}>
                  <option value="">{t(lang, 'selectTask')}</option>
                  {linkCandidates.map((x) => (
                    <option key={x.id} value={x.id}>
                      {linkProjectId
                        ? x.title
                        : `${x.title}（${data.projects.find((p) => p.id === x.projectId)?.name ?? '-'}）`}
                    </option>
                  ))}
                </select>
                <button
                  disabled={!linkTaskId}
                  onClick={() => {
                    linkDocTask(doc.id, linkTaskId);
                    setLinkTaskId('');
                  }}
                >
                  {t(lang, 'link')}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
